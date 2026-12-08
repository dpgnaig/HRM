import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

export interface Option {
  value: string
  label: string
}

/** Ô chọn một giá trị. Không dùng chuỗi rỗng làm value (Base UI coi là chưa chọn), hãy dùng "all". */
export function SimpleSelect({
  value,
  onChange,
  options,
  className,
  placeholder,
}: {
  value: string
  onChange: (v: string) => void
  options: Option[]
  className?: string
  /** Chữ hiện khi chưa chọn (value rỗng). */
  placeholder?: string
}) {
  return (
    <Select value={value || null} onValueChange={(v) => onChange(v == null ? '' : String(v))} items={options}>
      <SelectTrigger className={className ?? 'w-full'}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}