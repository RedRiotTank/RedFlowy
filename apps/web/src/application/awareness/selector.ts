import { uniqBy } from 'lodash-es';
import { useEffect, useMemo, useState } from 'react';
import { useSlate } from 'slate-react';
import { Awareness } from 'y-protocols/awareness';

import { useService } from '@/components/main/app.hooks';

import { AwarenessMetadata, AwarenessState, AwarenessUser, Cursor } from './types';
import { convertAwarenessSelection } from './utils';

// Re-export types for backward compatibility
export type { AwarenessMetadata, AwarenessSelection, AwarenessState, AwarenessUser, Cursor } from './types';

export function useUsersSelector(awareness?: Awareness) {
  const [users, setUsers] = useState<AwarenessUser[]>([]);

  useEffect(() => {
    const renderUsers = () => {
      const states = awareness?.getStates() as Map<number, AwarenessState>;

      const users: AwarenessUser[] = [];

      states?.forEach((state) => {
        if (!state.user) {
          return;
        }

        const uid = Number(state.user.uid);
        const meta = JSON.parse(state.metadata || '{}') as AwarenessMetadata;

        users.push({
          uid,
          name: meta.user_name,
          avatar: meta.user_avatar || '',
          timestamp: state.timestamp,
          device_id: state.user.device_id,
          color: '',
        });
      });

      // Keep presence order deterministic so avatars never jump around while awareness updates.
      setUsers(
        uniqBy(
          users.sort((a, b) => a.uid - b.uid),
          'uid'
        ).filter((user) => !!user.name)
      );
    };

    renderUsers();

    awareness?.on('change', renderUsers);
    return () => awareness?.off('change', renderUsers);
  }, [awareness]);

  return users;
}

export function useRemoteSelectionsSelector(awareness?: Awareness) {
  const [cursors, setCursors] = useState<Cursor[]>([]);
  const editor = useSlate();
  const service = useService();

  useEffect(() => {
    const renderCursors = () => {
      const states = awareness?.getStates() as Map<number, AwarenessState>;
      const cursors: Cursor[] = [];

      states?.forEach((state) => {
        if (!state.user) {
          return;
        }

        const uid = Number(state.user.uid);
        const meta = JSON.parse(state.metadata || '{}') as AwarenessMetadata;

        const deviceId = service?.getDeviceId();

        if (deviceId === state.user.device_id) {
          return;
        }

        if (state.selection) {
          const selection = state.selection;

          cursors.push({
            uid,
            name: meta.user_name,
            avatar: meta.user_avatar || '',
            cursorColor: meta.cursor_color,
            selectionColor: meta.selection_color,
            selection: selection,
            deviceId: state.user.device_id,
            timestamp: state.timestamp,
          });
        }
      });

      setCursors(
        uniqBy(
          cursors.sort((a, b) => a.uid - b.uid),
          'uid'
        )
      );
    };

    awareness?.on('change', renderCursors);
    return () => awareness?.off('change', renderCursors);
  }, [awareness, service]);

  const cursorsWithBaseRange = useMemo(() => {
    if (!cursors.length || !editor || !editor.children[0]) return [];

    const result = cursors.map((cursor) => {
      const baseRange = convertAwarenessSelection(cursor.selection, editor.children);

      return {
        ...cursor,
        baseRange,
      };
    });

    return result;
  }, [cursors, editor]);

  return cursorsWithBaseRange;
}
