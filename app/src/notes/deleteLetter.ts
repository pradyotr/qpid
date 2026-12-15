import { Alert } from 'react-native';
import * as db from '../lib/db';
import type { Note } from '../lib/types';

/** Asks first, then deletes the letter and calls `after`. The wish it carried is not touched. */
export function confirmDelete(note: Note, after: () => void) {
  const extra = note.shared
    ? ' the copy in your shared notebook stays there.'
    : note.wished
      ? " if your wish is still out there, it stays in fate's hands."
      : '';
  Alert.alert('delete this letter?', `it will be gone from your diary for good.${extra}`, [
    { text: 'keep it', style: 'cancel' },
    {
      text: 'delete it',
      style: 'destructive',
      onPress: () => {
        db.deleteNote(note.id).then(after, () => Alert.alert('hmm', "that letter couldn't be deleted. try again?"));
      },
    },
  ]);
}
