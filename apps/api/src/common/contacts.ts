/**
 * Numbers residents can tap to call. The help desk number is a placeholder
 * until the society gives a real one; set HELPDESK_PHONE to change it.
 * 112 is India's all-in-one emergency number (police, fire, ambulance).
 */
export interface HelpdeskContacts {
  helpdesk: { label: string; phone: string };
  emergency: { label: string; phone: string };
}

export function helpdeskContacts(): HelpdeskContacts {
  return {
    helpdesk: {
      label: 'Society help desk (24x7)',
      phone: process.env.HELPDESK_PHONE?.trim() || '+91 11 4000 1100',
    },
    emergency: { label: 'Emergency (police, fire, ambulance)', phone: '112' },
  };
}

/** tel: link target: digits and a leading + only. */
export const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;

/** Call buttons attached to emergency chat messages. */
export function callButtons() {
  const c = helpdeskContacts();
  return [
    {
      label: `📞 Call help desk ${c.helpdesk.phone}`,
      tel: telHref(c.helpdesk.phone),
    },
    { label: '🚑 Call 112', tel: telHref(c.emergency.phone) },
  ];
}
