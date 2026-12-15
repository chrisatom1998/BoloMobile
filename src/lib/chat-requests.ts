// Asha stays mounted under Settings and History. Cancel its pending requests
// before either screen changes consent, clears the chat or replaces the app ID.
const cancellations = new Set<() => void>();

export function onChatRequestCancellation(cancel: () => void) {
  cancellations.add(cancel);
  return () => { cancellations.delete(cancel); };
}

export function cancelPendingChatRequests() {
  cancellations.forEach((cancel) => cancel());
}
