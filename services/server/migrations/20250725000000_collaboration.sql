-- RedFlowy collaboration support: share links, guest members and per-view privacy/grants.

CREATE TABLE IF NOT EXISTS af_share_link (
  token TEXT PRIMARY KEY,
  workspace_id UUID NOT NULL REFERENCES af_workspace (workspace_id) ON DELETE CASCADE,
  view_id UUID,
  access_level INTEGER NOT NULL DEFAULT 10,
  created_by_uid BIGINT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_at TIMESTAMP WITH TIME ZONE,
  expires_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX IF NOT EXISTS idx_af_share_link_workspace
  ON af_share_link (workspace_id, view_id);

CREATE TABLE IF NOT EXISTS af_share_link_acceptance (
  token TEXT NOT NULL REFERENCES af_share_link (token) ON DELETE CASCADE,
  workspace_id UUID NOT NULL REFERENCES af_workspace (workspace_id) ON DELETE CASCADE,
  uid BIGINT NOT NULL,
  accepted_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (token, uid)
);

-- A guest is a user who joined a workspace through a share link or was granted access
-- to a single shared page. workspace_wide=false means only explicitly granted views
-- are visible (restricted page/guest-link member).
CREATE TABLE IF NOT EXISTS af_workspace_guest (
  workspace_id UUID NOT NULL REFERENCES af_workspace (workspace_id) ON DELETE CASCADE,
  uid BIGINT NOT NULL,
  workspace_wide BOOLEAN NOT NULL DEFAULT FALSE,
  access_level INTEGER NOT NULL DEFAULT 10,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (workspace_id, uid)
);

-- Marks a view (and its descendants) as private to owner_uid. Other workspace members
-- only see it if they have an explicit grant.
CREATE TABLE IF NOT EXISTS af_view_privacy (
  workspace_id UUID NOT NULL REFERENCES af_workspace (workspace_id) ON DELETE CASCADE,
  view_id UUID NOT NULL,
  owner_uid BIGINT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (workspace_id, view_id)
);

CREATE TABLE IF NOT EXISTS af_view_share_grant (
  workspace_id UUID NOT NULL REFERENCES af_workspace (workspace_id) ON DELETE CASCADE,
  view_id UUID NOT NULL,
  uid BIGINT NOT NULL,
  access_level INTEGER NOT NULL DEFAULT 10,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (workspace_id, view_id, uid)
);

CREATE INDEX IF NOT EXISTS idx_af_view_share_grant_uid
  ON af_view_share_grant (workspace_id, uid);
