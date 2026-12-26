import { Link } from "react-router-dom";
import { Compass } from "lucide-react";

export function NotFoundPage() {
  return (
    <section className="page page-not-found">
      <div className="card not-found-card">
        <Compass size={40} aria-hidden="true" />
        <h1 className="page-title">404</h1>
        <p className="page-subtitle">Страница не найдена.</p>
        <Link className="btn btn-primary" to="/">
          На главную
        </Link>
      </div>
    </section>
  );
}
