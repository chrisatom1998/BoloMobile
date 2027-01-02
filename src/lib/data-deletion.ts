import { useSyncExternalStore } from 'react';

import { showAppAlert } from '@/lib/app-alert';
import { canUseBrowserData, runBrowserDataDeletion } from '@/lib/browser-data-deletion';
import { cancelPendingChatRequests } from '@/lib/chat-requests';
import { clearAllPracticeReminders } from '@/lib/practice-reminder';
import { syncOutbox } from '@/lib/sync-outbox';
import { deleteMobileData } from '@/services/bolo-api';

// A confirmed deletion belongs to the installation. Leaving Settings must
// neither cancel the wipe nor allow a second screen to submit it again.
let deleting = false;
const subscribers = new Set<() => void>();

function subscribe(listener: () => void) {
  subscribers.add(listener);
  return () => { subscribers.delete(listener); };
}

function setDeleting(value: boolean) {
  deleting = value;
  subscribers.forEach((listener) => listener());
}

export function deletionInProgress() {
  return deleting;
}

export function useDeletionInProgress() {
  return useSyncExternalStore(subscribe, deletionInProgress, () => false);
}

export async function deleteBoloData(oldClientId: string, clearLocalData: () => Promise<void>) {
  if (deleting || !canUseBrowserData()) return;
  setDeleting(true);
  try {
    await runBrowserDataDeletion(async () => {
      cancelPendingChatRequests();
      // Stop retries before contacting the server so a delivered report cannot
      // reappear after deletion. The local wipe retries failed outbox cleanup.
      void syncOutbox.clear().catch((error: unknown) => {
        console.warn('Bolo could not clear queued reports before deletion.', error);
      });
      let serverFailed = false;
      try {
        await deleteMobileData(oldClientId);
      } catch {
        serverFailed = true;
      }
      try {
        await clearAllPracticeReminders();
      } catch (error) {
        console.warn('Bolo could not clear every practice reminder before deletion.', error);
      }
      // The ID rotates on a successful local wipe. Keep the old one for support.
      const serverWarning = `so your reports may still be stored there. To have them deleted, contact support with this old app ID: ${oldClientId}.`;
      try {
        await clearLocalData();
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Bolo could not delete all data from this device. Check available storage and try again.';
        showAppAlert('Could not delete data', serverFailed ? `${message} Bolo also couldn’t reach the server, ${serverWarning}` : message);
        return;
      }
      if (serverFailed) {
        showAppAlert('Deleted from this device', `Your data on this device was deleted. Bolo couldn’t reach the server, ${serverWarning}`);
      } else {
        showAppAlert('Bolo data deleted', 'Stored reports and data on this device were deleted. Bolo created a new random app identifier.');
      }
    });
  } catch (error) {
    console.warn('Bolo could not coordinate browser data deletion.', error);
    showAppAlert('Could not delete data', 'Bolo could not start deleting this browser’s data. Check that browser storage is available and try again.');
  } finally {
    setDeleting(false);
  }
}
