import { MessageSquare, ThumbsDown, ThumbsUp } from "lucide-react";

/** Лічильники на плитці фото; червоний бейдж — непрочитані коментарі. */
export function PhotoStats({ photo }) {
  return (
    <span className="photo-stats">
      <span title="Подобається"><ThumbsUp size={12} /> {photo.likes}</span>
      <span title="Не подобається"><ThumbsDown size={12} /> {photo.dislikes}</span>
      <span title="Коментарі">
        <MessageSquare size={12} /> {photo.commentCount}
        {photo.unread > 0 && <b className="photo-stats-unread">+{photo.unread}</b>}
      </span>
    </span>
  );
}
