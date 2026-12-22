/** Standalone forms (#254) in the browser. Pure. */

export const day = (v) => (v ? new Date(v).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
export const isoDay = (v) => (v ? new Date(`${v}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

/** Where a standalone form stands for a researcher: a label, a line of text and the button. */
export function formStatus(f) {
  if (f.response?.status === 'SUBMITTED') return { label: 'Submitted', tone: 'success', text: `You sent your answers on ${day(f.response.submittedAt)}.`, action: 'View' };
  if (f.window.state === 'NOT_OPEN') return { label: 'Not open yet', tone: 'default', text: `Opens on ${isoDay(f.window.opensAt)}.`, action: 'View' };
  if (f.window.state === 'CLOSED') return { label: 'Closed', tone: 'default', text: `Closed on ${isoDay(f.window.closesAt)}.`, action: f.response ? 'View' : null };
  const until = f.window.closesAt ? ` Open until ${isoDay(f.window.closesAt)}.` : '';
  if (f.response?.status === 'DRAFT') return { label: 'In progress', tone: 'warning', text: `Your answers are saved, not sent.${until}`, action: 'Continue' };
  return { label: 'Open', tone: 'info', text: `Not started.${until}`, action: 'Start' };
}

