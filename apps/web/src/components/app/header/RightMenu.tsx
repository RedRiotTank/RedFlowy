import { Divider, Tooltip } from '@mui/material';
import { REDFLOWY_GITHUB_URL } from '@/constants/links';

import { ReactComponent as Logo } from '@/assets/icons/logo.svg';
import { useAppViewId } from '@/components/app/app.hooks';

import ShareButton from 'src/components/app/share/ShareButton';

import MoreActions from './MoreActions';
import { Users } from './Users';

function RightMenu() {
  const viewId = useAppViewId();

  return (
    <div className={'flex items-center gap-2'}>
      <Users viewId={viewId} />
      {viewId && <ShareButton viewId={viewId} />}
      {viewId && <MoreActions viewId={viewId} />}

      <Divider orientation={'vertical'} className={'mx-2'} flexItem />
      <Tooltip title={'RedFlowy on GitHub'}>
        <button
          type={'button'}
          aria-label={'RedFlowy on GitHub'}
          onClick={() => window.open(REDFLOWY_GITHUB_URL, '_blank', 'noopener,noreferrer')}
        >
          <Logo className={'h-6 w-6'} />
        </button>
      </Tooltip>
    </div>
  );
}

export default RightMenu;
