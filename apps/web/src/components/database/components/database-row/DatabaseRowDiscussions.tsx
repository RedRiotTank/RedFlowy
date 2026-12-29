import { useCallback, useEffect, useMemo, useState } from 'react';
import * as Y from 'yjs';
import { nanoid } from 'nanoid';
import { useTranslation } from 'react-i18next';

import { useDatabaseContext, useReadOnly, useRowLayoutSettings } from '@/application/database-yjs';
import { YjsEditorKey } from '@/application/types';
import { useCurrentUser } from '@/components/main/app.hooks';
import RowSection from '@/components/database/components/database-row/RowSection';
import { Button } from '@/components/ui/button';
import { TextareaAutosize } from '@mui/material';
import dayjs from 'dayjs';

interface DiscussionReply {
  id: string;
  author: string;
  content: string;
  createdAt: string;
}

interface DiscussionThread extends DiscussionReply {
  replies: DiscussionReply[];
}

function readReply(map: Y.Map<unknown>): DiscussionReply {
  return {
    id: String(map.get('id') || ''),
    author: String(map.get('author') || ''),
    content: String(map.get('content') || ''),
    createdAt: String(map.get('created_at') || ''),
  };
}

function readThreads(rowDoc: Y.Doc | undefined): DiscussionThread[] {
  if (!rowDoc) return [];

  try {
    const root = rowDoc.getMap(YjsEditorKey.data_section);
    const raw = root.get('discussions') as Y.Array<Y.Map<unknown>> | undefined;

    if (!raw || !(raw instanceof Y.Array)) return [];

    return raw.toArray().map((thread) => {
      const repliesRaw = thread.get('replies') as Y.Array<Y.Map<unknown>> | undefined;
      const replies = repliesRaw instanceof Y.Array ? repliesRaw.toArray().map(readReply) : [];

      return { ...readReply(thread), replies };
    });
  } catch {
    return [];
  }
}

export function DatabaseRowDiscussions({ rowId }: { rowId: string; }) {
  const { t } = useTranslation();
  const readOnly = useReadOnly();
  const layout = useRowLayoutSettings();
  const context = useDatabaseContext();
  const currentUser = useCurrentUser();
  const rowDoc = context.rowDocMap?.[rowId];
  const [threads, setThreads] = useState<DiscussionThread[]>([]);
  const [newThread, setNewThread] = useState('');
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');

  useEffect(() => {
    if (!rowDoc) {
      setThreads([]);
      return;
    }

    const root = rowDoc.getMap(YjsEditorKey.data_section);
    const update = () => setThreads(readThreads(rowDoc));

    update();
    root.observeDeep(update);
    return () => root.unobserveDeep(update);
  }, [rowDoc]);

  const author = currentUser?.name || currentUser?.email || 'Me';

  const addThread = useCallback(() => {
    const content = newThread.trim();

    if (!content || !rowDoc) return;
    rowDoc.transact(() => {
      const root = rowDoc.getMap(YjsEditorKey.data_section);
      let discussions = root.get('discussions') as Y.Array<Y.Map<unknown>> | undefined;

      if (!discussions || !(discussions instanceof Y.Array)) {
        discussions = new Y.Array();
        root.set('discussions', discussions);
      }

      const thread = new Y.Map();
      const replies = new Y.Array();

      thread.set('id', nanoid());
      thread.set('author', author);
      thread.set('content', content);
      thread.set('created_at', dayjs().toISOString());
      thread.set('replies', replies);
      discussions.push([thread]);
    });
    setNewThread('');
  }, [author, newThread, rowDoc]);

  const addReply = useCallback(
    (threadId: string) => {
      const content = replyText.trim();

      if (!content || !rowDoc) return;
      rowDoc.transact(() => {
        const root = rowDoc.getMap(YjsEditorKey.data_section);
        const discussions = root.get('discussions') as Y.Array<Y.Map<unknown>> | undefined;

        if (!discussions || !(discussions instanceof Y.Array)) return;
        const thread = discussions.toArray().find((item) => item.get('id') === threadId);

        if (!thread) return;
        let replies = thread.get('replies') as Y.Array<Y.Map<unknown>> | undefined;

        if (!replies || !(replies instanceof Y.Array)) {
          replies = new Y.Array();
          thread.set('replies', replies);
        }

        const reply = new Y.Map();

        reply.set('id', nanoid());
        reply.set('author', author);
        reply.set('content', content);
        reply.set('created_at', dayjs().toISOString());
        replies.push([reply]);
      });
      setReplyText('');
      setReplyingTo(null);
    },
    [author, replyText, rowDoc]
  );

  const count = useMemo(() => threads.reduce((sum, thread) => sum + 1 + thread.replies.length, 0), [threads]);

  return (
    <div className='w-full'>
      <RowSection
        title={t('grid.rowPage.discussions')}
        mode={layout.discussions || 'minimized'}
        count={count}
        testId='row-discussions-section'
      >
        {!readOnly && (
          <div className='flex flex-col gap-2'>
            <TextareaAutosize
              minRows={2}
              value={newThread}
              onChange={(event) => setNewThread(event.target.value)}
              placeholder={t('grid.rowPage.addDiscussion')}
              className='w-full resize-none rounded-300 border border-border-primary bg-background-primary px-2 py-1.5 text-sm text-text-primary outline-none'
            />
            <div className='flex justify-end'>
              <Button size='sm' disabled={!newThread.trim()} onClick={addThread}>
                {t('grid.rowPage.postDiscussion')}
              </Button>
            </div>
          </div>
        )}
        {threads.length === 0 ? (
          <div className='text-sm text-text-tertiary'>{t('grid.rowPage.noDiscussions')}</div>
        ) : (
          <div className='flex flex-col gap-2'>
            {threads.map((thread) => (
              <div key={thread.id} className='rounded-300 border border-border-primary bg-background-primary p-2'>
                <div className='flex items-center justify-between gap-2 text-xs text-text-secondary'>
                  <span className='font-medium text-text-primary'>{thread.author}</span>
                  <span>{dayjs(thread.createdAt).format('YYYY-MM-DD HH:mm')}</span>
                </div>
                <div className='mt-1 whitespace-pre-wrap text-sm text-text-primary'>{thread.content}</div>
                {thread.replies.length > 0 && (
                  <div className='mt-2 flex flex-col gap-1.5 border-l-2 border-border-primary pl-2'>
                    {thread.replies.map((reply) => (
                      <div key={reply.id}>
                        <div className='flex items-center justify-between gap-2 text-xs text-text-secondary'>
                          <span className='font-medium text-text-primary'>{reply.author}</span>
                          <span>{dayjs(reply.createdAt).format('YYYY-MM-DD HH:mm')}</span>
                        </div>
                        <div className='whitespace-pre-wrap text-sm text-text-primary'>{reply.content}</div>
                      </div>
                    ))}
                  </div>
                )}
                {!readOnly && (
                  <div className='mt-2'>
                    {replyingTo === thread.id ? (
                      <div className='flex flex-col gap-1.5'>
                        <TextareaAutosize
                          minRows={1}
                          value={replyText}
                          onChange={(event) => setReplyText(event.target.value)}
                          placeholder={t('grid.rowPage.replyDiscussion')}
                          className='w-full resize-none rounded-300 border border-border-primary bg-background-primary px-2 py-1 text-sm text-text-primary outline-none'
                        />
                        <div className='flex justify-end gap-1'>
                          <Button variant='ghost' size='sm' onClick={() => { setReplyingTo(null); setReplyText(''); }}>
                            {t('button.cancel')}
                          </Button>
                          <Button size='sm' disabled={!replyText.trim()} onClick={() => addReply(thread.id)}>
                            {t('grid.rowPage.replyDiscussion')}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <Button variant='ghost' size='sm' className='h-6 px-1 text-xs' onClick={() => setReplyingTo(thread.id)}>
                        {t('grid.rowPage.replyDiscussion')}
                      </Button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </RowSection>
    </div>
  );
}

export default DatabaseRowDiscussions;
