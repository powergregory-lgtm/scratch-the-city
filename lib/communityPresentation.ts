export type CommunitySection = 'stories' | 'explorers';

export function communityFeedKey(userId: string | null, tab: string): string | null {
  return userId && (tab === 'Community' || tab === 'Profile') ? JSON.stringify([userId, tab]) : null;
}

export function explorerDirectoryKey(userId: string | null, search: string): string | null {
  return userId ? JSON.stringify([userId, search]) : null;
}

export function scopedCommunityRows<T>(rows: T[], loadedKey: string | null, requestedKey: string | null): T[] {
  return requestedKey !== null && loadedKey === requestedKey ? rows : [];
}

export function communityStoryHasMore(body: string): boolean {
  return body.length > 200 || body.split(/\r?\n/).length > 4;
}

export function communityAudienceLabel(visibility: 'public' | 'followers' | 'private'): string {
  return visibility === 'private' ? 'Only me' : visibility === 'followers' ? 'Followers' : 'Public';
}

export function publicExplorerKey(viewerId: string | null, explorerId: string | null, tab: string): string | null {
  return viewerId && explorerId && tab === 'Community' ? JSON.stringify([viewerId, explorerId]) : null;
}

export function publicExplorerViewState(
  requestedKey: string | null, loadedKey: string | null,
  loading: boolean, hasProfile: boolean
): 'closed' | 'loading' | 'available' | 'unavailable' {
  if (!requestedKey) return 'closed';
  if (loading || requestedKey !== loadedKey) return 'loading';
  if (hasProfile) return 'available';
  return 'unavailable';
}
