export const toSocialDto = (row) => ({
  likes: row.likes,
  dislikes: row.dislikes,
  myReaction: row.my_reaction ?? 0,
  commentCount: row.comments,
  unread: row.unread,
  blocked: Boolean(row.blocked),
});

export const toOwnDto = (row) => ({
  id: String(row.id),
  size: row.size,
  status: row.status,
  createdAt: row.created_at,
  // щойно завантажене фото ще не має лічильників
  ...toSocialDto({ likes: 0, dislikes: 0, comments: 0, unread: 0, ...row }),
});

export const toFeedDto = (row) => ({
  ...toOwnDto(row),
  owner: { login: row.owner_login, color: row.owner_color },
});
