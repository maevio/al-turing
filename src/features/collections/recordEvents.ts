// Records change in places that know nothing of the view showing them (the global trash). The open
// collection hears about it here and asks again.
export const recordsChanged = new EventTarget();

export function announceRecordsChanged(): void {
  recordsChanged.dispatchEvent(new Event("changed"));
}
