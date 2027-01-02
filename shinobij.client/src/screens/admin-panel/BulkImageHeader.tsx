export function BulkImageHeader({ title, open, onToggle }: { title: string; open: boolean; onToggle: () => void }) {
    return (
        <button type="button" className="bulk-image-header" aria-expanded={open} onClick={onToggle}>
            <span><span aria-hidden="true">🖼️ </span>{title}</span>
            <span className="bulk-image-chevron" aria-hidden="true">{open ? "▾" : "▸"}</span>
        </button>
    );
}
