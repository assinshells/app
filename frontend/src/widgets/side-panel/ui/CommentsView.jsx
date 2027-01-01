import { useEffect, useState } from "react";

import { fetchGalleryPhotoUrl, fetchGalleryThreads } from "@shared/api/gallery.api.js";
import { AppScrollbar } from "@shared/ui/scrollbar";

import { GalleryThumb } from "./GalleryThumb.jsx";
import { PhotoStats } from "./PhotoStats.jsx";
import { PhotoViewer } from "./PhotoViewer.jsx";

/** CommentsView — фото з коментарями: спершу з непрочитаними. */
export function CommentsView() {
  const [photos, setPhotos] = useState(null);
  const [error, setError] = useState(null);
  const [viewer, setViewer] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      fetchGalleryThreads()
        .then((data) => {
          if (cancelled) return;
          setPhotos(data.photos);
          setError(null);
        })
        .catch(() => !cancelled && setError("Не вдалося завантажити коментарі"));
    load();
    const timer = setInterval(load, 30_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  const open = async (photo) => {
    try {
      setViewer({ photo, src: await fetchGalleryPhotoUrl(photo.id) });
    } catch {
      setError("Не вдалося завантажити фото");
    }
  };

  const patch = (id, next) =>
    setPhotos((prev) => prev?.map((p) => (p.id === id ? { ...p, ...next } : p)));

  return (
    <AppScrollbar>
      {error && <div className="alert alert-danger m-3 py-2" role="alert">{error}</div>}
      {!photos && !error && <div className="gallery-state">Завантаження…</div>}
      {photos?.length === 0 && <div className="gallery-state">Коментарів ще немає. Відкрийте фото в галереї та напишіть перший.</div>}
      <ul className="thread-list">
        {photos?.map((photo) => (
          <li key={photo.id}>
            <button type="button" className={`thread${photo.unread ? " is-unread" : ""}`} onClick={() => open(photo)}>
              <span className="thread-thumb"><GalleryThumb id={photo.id} /></span>
              <span className="thread-text">
                <strong>{photo.owner.login}</strong>
                <span>{photo.lastComment.login}: {photo.lastComment.body}</span>
                <PhotoStats photo={photo} />
              </span>
            </button>
          </li>
        ))}
      </ul>
      {viewer && <PhotoViewer {...viewer} onClose={() => setViewer(null)} onChange={patch} />}
    </AppScrollbar>
  );
}
