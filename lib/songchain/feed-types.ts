export type SongchainCreatedPost = {
  postId: string;
  content: string;
  authorAddress?: string;
  thumbnailUrl?: string;
  title?: string;
  /** Transaction hash when Lens returns a post but the indexer has not resolved an id yet. */
  txHash?: string;
};

export type PendingFeedPost = {
  kind: 'pending';
  localId: string;
  postId?: string;
  txHash?: string;
  content: string;
  thumbnailUrl?: string;
  title?: string;
  timedOut?: boolean;
};
