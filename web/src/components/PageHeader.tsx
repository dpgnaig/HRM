/** Phần đầu nội dung trang: mô tả ngắn và vùng nút bên phải. Tiêu đề trang nằm ở header cố định của Layout. */
export function PageHeader({ description, children }: { description?: string; children?: React.ReactNode }) {
  if (!description && !children) return null
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      {description ? <p className="max-w-2xl text-sm text-muted-foreground">{description}</p> : <span />}
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  )
}