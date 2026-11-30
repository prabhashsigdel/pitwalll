import { useEffect, useState } from "react";

/** `value`, but only after it has stopped changing for `ms` (the first value is immediate). */
export function useDebounced<T>(value: T, ms: number, key: unknown = value): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands in for `value`'s identity
  }, [key, ms]);
  return settled;
}
