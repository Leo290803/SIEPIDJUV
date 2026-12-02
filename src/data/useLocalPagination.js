import { useState } from "react";

export function useLocalPagination(rows) {
  const [limit, setLimit] = useState(10);
  const [requestedOffset, setOffset] = useState(0);
  const total = rows.length;
  const offset = Math.min(requestedOffset, Math.floor(Math.max(0,total-1)/limit)*limit);
  return {
    rows: rows.slice(offset,offset+limit),
    pagination: {
      total, offset, limit, onPage: setOffset,
      onLimit: size => {
        setOffset(0);
        setLimit(size);
      },
    },
  };
}
