import React, { useMemo } from 'react';

import { useDatabaseView } from '@/application/database-yjs';
import { DatabaseViewLayout, YjsDatabaseKey } from '@/application/types';
import BoardSettings from '@/components/database/components/settings/BoardSettings';

import GridSettings from './GridSettings';
import ListSettings from './ListSettings';

function Settings ({
  children,
}: {
  children: React.ReactNode;
}) {
  const view = useDatabaseView();

  const layout = Number(view?.get(YjsDatabaseKey.layout));

  const Component = useMemo(() => {

    switch (layout) {
      case DatabaseViewLayout.Grid:
      case DatabaseViewLayout.Calendar:
      case DatabaseViewLayout.Gallery:
        return GridSettings;
      case DatabaseViewLayout.List:
        return ListSettings;
      case DatabaseViewLayout.Board:
        return BoardSettings;
      default:
        return null;
    }
  }, [layout]);

  if (!Component) {
    return null;
  }

  return (
    <Component>{children}</Component>
  );
}

export default Settings;