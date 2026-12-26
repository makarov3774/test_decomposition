import { useParams } from "react-router-dom";

export function BoardPage() {
  const { projectId } = useParams<{ projectId: string }>();
  return (
    <section className="page">
      <h1 className="page-title">Доска проекта</h1>
      <p className="page-subtitle">
        Доска задач проекта {projectId ?? "—"} будет реализована в отдельной задаче.
      </p>
    </section>
  );
}
