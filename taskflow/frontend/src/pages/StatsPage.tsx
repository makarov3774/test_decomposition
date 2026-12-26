import { useParams } from "react-router-dom";

export function StatsPage() {
  const { projectId } = useParams<{ projectId: string }>();
  return (
    <section className="page">
      <h1 className="page-title">Статистика</h1>
      <p className="page-subtitle">
        Статистика проекта {projectId ?? "—"} будет реализована в отдельной задаче.
      </p>
    </section>
  );
}
