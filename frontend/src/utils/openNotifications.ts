/** Any page may ask the bell at the top right to open its list. */
export const OPEN_NOTIFICATIONS = 'lydo:open-notifications'

export const openNotifications = () => window.dispatchEvent(new Event(OPEN_NOTIFICATIONS))
