type TimeInputProps = {
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
};

export function TimeInput({ value, disabled, onChange }: TimeInputProps) {
  return (
    <input
      type="text"
      inputMode="numeric"
      placeholder="HH:MM"
      title="Horário de 00:00 a 23:59. Exemplo: 08:30."
      pattern="([01][0-9]|2[0-3]):[0-5][0-9]"
      required
      value={value}
      disabled={disabled}
      onChange={(event) => {
        const digits = event.target.value.replace(/\D/g, "").slice(0, 4);
        onChange(digits.length > 2 ? `${digits.slice(0, 2)}:${digits.slice(2)}` : digits);
      }}
    />
  );
}
