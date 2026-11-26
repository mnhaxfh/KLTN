import { useEffect, useId, useState } from "react";
import { Button, Calendar, X } from "@app/ui";

export interface DateRange {
  from: Date | null;
  to: Date | null;
}
export function DateRangePicker({
  value,
  onChange,
  placeholder = "Chọn khoảng ngày",
}: {
  value: DateRange;
  onChange: (range: DateRange, changedField?: keyof DateRange) => void;
  placeholder?: string;
}) {
  const id = useId();
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    setDraft(value);
  }, [value]);
  return (
    <fieldset
      aria-label={placeholder}
      className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2"
    >
      {(["from", "to"] as const).map((key) => (
        <div key={key} className="min-w-0 space-y-1">
          <label
            htmlFor={`${id}-${key}`}
            className="text-xs font-medium text-muted-foreground"
          >
            {key === "from" ? "Từ ngày" : "Đến ngày"}
          </label>
          <Calendar
            inputId={`${id}-${key}`}
            value={draft[key]}
            dateFormat="dd/mm/yy"
            showIcon
            showButtonBar
            onChange={(event) => {
              const date = event.value ?? null;
              setDraft((previous) => ({ ...previous, [key]: date }));
              onChange({ ...draft, [key]: date }, key);
            }}
            className="w-full"
            inputClassName="w-full min-w-0"
            monthNavigator
            yearNavigator
            yearRange="2020:2100"
          />
        </div>
      ))}
      {(draft.from || draft.to) && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            const empty = { from: null, to: null };
            setDraft(empty);
            onChange(empty);
          }}
          className="sm:col-span-2"
        >
          <X size={14} />
          Xóa khoảng ngày
        </Button>
      )}
    </fieldset>
  );
}
