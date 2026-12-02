import logging
import os
import re
import uuid

import httpx
try:
    from openai import OpenAI, APIConnectionError, AuthenticationError
except ImportError:  # openai not installed — chatbot will degrade gracefully
    OpenAI = None
    APIConnectionError = Exception
    AuthenticationError = Exception
    logging.getLogger(__name__).error('openai package is not installed; chatbot is disabled')
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .context import build_context
from .direct import school_answer
from .models import ChatMessage, ChatSession
from .retrieval import lookup
from .scope import SCOPE_RULES, SYSTEM_GUIDE
from .serializers import ChatSessionSerializer
from .throttles import ChatBurstThrottle, ChatDailyThrottle

logger = logging.getLogger(__name__)

GROQ_BASE_URL = "https://api.groq.com/openai/v1"
# GROQ_MODEL in .env is tried first, then the defaults below. (The llama-3.1-8b and llama-3.3-70b models were retired by Groq
# in August 2026; the gpt-oss models are its named replacements.)
GROQ_MODELS = list(dict.fromkeys(m for m in [
    os.getenv("GROQ_MODEL", ""),
    "openai/gpt-oss-120b",
    "openai/gpt-oss-20b",
] if m))

SYSTEM_PROMPT = (
    "You are the LYDO Assistant of the Local Youth Development Office Platform (LYDOP). "
    "Be friendly, concise, and helpful. Format replies cleanly: short paragraphs, one blank line between sections, bullet lists with \"- \" and numbered steps with \"1.\"; no tables, no nested lists. "
    "Respond in English or Filipino based on the user's language. "
    "For current events, scholarships, jobs, or FAQs, use ONLY the live portal data provided below and tell the user which page of the portal to open. "
    "Use numbers and lists exactly as the data gives them; never estimate or recount differently from one answer to the next. "
    "If the user questions or corrects an earlier answer, check it against the data; if you were wrong, say so plainly and give the right one. "
    "Never name an official, officer, date, venue, deadline, requirement or link unless it is written in the data given to you; if it is not there, say it is not in the LYDOP records. "
    "Never ask for passwords, OTPs, or ID numbers.\n\n"
    + SCOPE_RULES + "\n\n" + SYSTEM_GUIDE
)

MAX_MESSAGE_CHARS = 1000
MAX_HISTORY_CHARS = 900   # an earlier long reply is cut down so that it does not use up the model's budget


def _may_read(session, user):
    """A conversation that belongs to an account is read and continued only by that account: it may hold what only they may see."""
    return session.user_id is None or bool(user and user.is_authenticated and session.user_id == user.id)


def _drop_unknown_links(reply, known):
    """The model may only point to pages of the portal, or to addresses that were in what it was given."""
    def keep(url):
        return url.startswith('/') and not url.startswith('//') or url in known

    reply = re.sub(r'\[([^\]]*)\]\(([^)\s]*)\)', lambda m: m.group(0) if keep(m.group(2)) else m.group(1), reply)
    return re.sub(r'(?<!\()https?://[^\s)\]]+', lambda m: m.group(0) if m.group(0).rstrip('.,') in known else '', reply)


class ChatbotView(APIView):
    """POST: send a message and receive an AI reply. GET: retrieve chat history by session_key."""

    permission_classes = [AllowAny]
    throttle_classes = [ChatBurstThrottle, ChatDailyThrottle]

    # ------------------------------------------------------------------
    # GET  /api/chatbot/?session_key=<key>
    # ------------------------------------------------------------------
    def get(self, request):
        session_key = request.query_params.get('session_key')
        if not session_key:
            return Response(
                {'error': 'session_key query parameter is required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        session = get_object_or_404(ChatSession, session_key=session_key)
        if not _may_read(session, request.user):
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        serializer = ChatSessionSerializer(session)
        return Response(serializer.data, status=status.HTTP_200_OK)

    # ------------------------------------------------------------------
    # POST  /api/chatbot/
    # ------------------------------------------------------------------
    def post(self, request):
        message_text = str(request.data.get('message', '')).strip()
        if not message_text:
            return Response(
                {'error': 'message is required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        message_text = message_text[:MAX_MESSAGE_CHARS]

        # Resolve or create session
        session_key = request.data.get('session_key') or str(uuid.uuid4())
        user = request.user if request.user.is_authenticated else None
        session, _ = ChatSession.objects.get_or_create(
            session_key=session_key,
            defaults={'user': user},
        )
        # A session that belongs to someone else must never be continued (or its history
        # fed to the model) just because the caller knows or guessed its key.
        if not _may_read(session, user):
            session_key = str(uuid.uuid4())
            session = ChatSession.objects.create(session_key=session_key, user=user)
        elif user is not None and session.user_id is None:
            # once someone signs in, the conversation is theirs: answers from here on may be meant for their account only
            session.user = user
            session.save(update_fields=['user'])

        # Persist the incoming user message
        ChatMessage.objects.create(session=session, role='user', content=message_text)

        recent_messages = list(session.messages.order_by('created_at'))[-10:]
        asked = [m.content for m in recent_messages if m.role == 'user']

        # Counts and lists of schools are written by the system, so they are always the same and always right
        try:
            exact = school_answer(message_text, asked[:-1])
        except Exception:  # noqa: BLE001 - the model can still answer
            logger.exception('exact school answer failed')
            exact = None
        if exact:
            ChatMessage.objects.create(session=session, role='assistant', content=exact)
            return Response({'reply': exact, 'session_key': session_key}, status=status.HTTP_200_OK)

        # Questions about the records of the portal are read from the database, now, with this person's permissions
        records = None
        try:
            found, records = lookup(message_text, asked[:-1], user)
        except Exception:  # noqa: BLE001 - the model can still answer
            logger.exception('record lookup failed')
            found = None
        if found:
            ChatMessage.objects.create(session=session, role='assistant', content=found)
            return Response({'reply': found, 'session_key': session_key}, status=status.HTTP_200_OK)

        # Check API key
        api_key = os.getenv('GROQ_API_KEY', '')
        if not api_key:
            reply = 'AI chatbot is not configured. Please contact the administrator.'
            ChatMessage.objects.create(session=session, role='assistant', content=reply)
            return Response({'reply': reply, 'session_key': session_key}, status=status.HTTP_200_OK)

        # the earlier questions too, so a follow-up such as "and the public ones?" still carries what it is about
        live_data = build_context(message_text, earlier=' '.join(asked[-3:-1])[-600:])
        system_content = SYSTEM_PROMPT
        if live_data:
            system_content += '\n\nLIVE PORTAL DATA (as of now):\n' + live_data
        if records:
            system_content += '\n\nRECORDS FOR THIS QUESTION (from the database now; use only these facts):\n' + records[:4000]
        api_messages = [
            {'role': 'system', 'content': system_content},
            *[{'role': msg.role, 'content': msg.content[:MAX_HISTORY_CHARS]} for msg in recent_messages],
        ]

        # Call Groq API (OpenAI-compatible)
        try:
            client = OpenAI(
                api_key=api_key,
                base_url=GROQ_BASE_URL,
                # OUTBOUND_PROXY is needed on PythonAnywhere free accounts
                # (http://proxy.server:3128); unset locally.
                http_client=httpx.Client(
                    # Certificates are checked by default. Only turn this off on a development PC behind SSL inspection
                    # (CHATBOT_VERIFY_SSL=False); never in production, because the API key travels on this connection.
                    verify=os.getenv('CHATBOT_VERIFY_SSL', 'True').strip().lower() != 'false',
                    proxy=os.getenv('OUTBOUND_PROXY') or None,
                    timeout=30,
                ),
            )
            # Try each model in turn; skip ones the key cannot access (404/403).
            reply = None
            last_exc = None
            for model_name in GROQ_MODELS:
                try:
                    response = client.chat.completions.create(
                        model=model_name,
                        messages=api_messages,
                        max_tokens=1500,   # the gpt-oss models think first, and that counts too
                        extra_body={'reasoning_effort': 'low'} if 'gpt-oss' in model_name else None,
                        temperature=0.2,   # low: stick to the guide and the live data
                    )
                    reply = (response.choices[0].message.content or '').strip() or None
                    if reply is None:   # nothing came back (all of it went into thinking): ask the next model
                        last_exc = RuntimeError(f'empty reply from {model_name}')
                        continue
                    break
                except Exception as exc:  # noqa: BLE001
                    if getattr(exc, 'status_code', None) in (400, 403, 404, 413, 429):   # 413/429: this model's budget is used up, another has its own
                        last_exc = exc
                        continue
                    raise
            if reply is None:
                raise last_exc
        except APIConnectionError:
            reply = 'Could not connect to the AI service. Please try again later.'
        except AuthenticationError:
            reply = 'AI chatbot is not configured correctly. Please contact the administrator.'
        except Exception:  # noqa: BLE001
            logger.exception('Chatbot request failed')
            reply = 'Sorry, the assistant is having trouble right now. Please try again in a moment.'

        reply = _drop_unknown_links(reply, system_content)

        # Persist assistant reply
        ChatMessage.objects.create(session=session, role='assistant', content=reply)

        return Response({'reply': reply, 'session_key': session_key}, status=status.HTTP_200_OK)


class ChatHistoryView(APIView):
    """GET /api/chatbot/history/<session_key>/"""

    permission_classes = [AllowAny]

    def get(self, request, session_key):
        session = get_object_or_404(ChatSession, session_key=session_key)
        if not _may_read(session, request.user):
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        serializer = ChatSessionSerializer(session)
        return Response(serializer.data, status=status.HTTP_200_OK)
