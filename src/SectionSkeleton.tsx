export default function SectionSkeleton({
  variant = "rows",
  count = 3,
  label = "Carregando conteúdo",
}: {
  variant?: "rows" | "cards" | "form";
  count?: number;
  label?: string;
}) {
  return (
    <div className={`section-skeleton section-skeleton-${variant}`} role="status" aria-label={label}>
      {Array.from({ length: count }, (_, index) => (
        <div className="section-skeleton-item" key={index} aria-hidden="true">
          <span className="skeleton-line skeleton-line-short" />
          <span className="skeleton-line skeleton-line-long" />
          {variant !== "form" && <span className="skeleton-line skeleton-line-medium" />}
        </div>
      ))}
    </div>
  );
}
