export function formatISTTime(dateInput?: string | Date, fallbackTs?: string): string {
  let d: Date;
  if (dateInput) {
    d = new Date(dateInput);
    if (isNaN(d.getTime())) {
      d = new Date();
    }
  } else {
    d = new Date();
  }

  const now = new Date();

  // Get IST date strings (YYYY-MM-DD in Asia/Kolkata timezone)
  const getISTDateString = (date: Date) => {
    return date.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  };

  const itemISTDate = getISTDateString(d);
  const nowISTDate = getISTDateString(now);

  // Check if yesterday in IST
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const yesterdayISTDate = getISTDateString(yesterday);

  const timeStr = d.toLocaleTimeString('en-US', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).toUpperCase();

  if (itemISTDate === nowISTDate) {
    return `${timeStr} IST`;
  } else if (itemISTDate === yesterdayISTDate) {
    return `Yesterday ${timeStr} IST`;
  } else {
    const dateStr = d.toLocaleDateString('en-US', {
      timeZone: 'Asia/Kolkata',
      month: 'short',
      day: 'numeric',
    });
    return `${dateStr}, ${timeStr} IST`;
  }
}

export function formatWireTimeCompact(dateInput?: string | Date): string {
  let d: Date;
  if (dateInput) {
    d = new Date(dateInput);
    if (isNaN(d.getTime())) {
      d = new Date();
    }
  } else {
    d = new Date();
  }

  const now = new Date();
  const getISTDateString = (date: Date) =>
    date.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

  const itemISTDate = getISTDateString(d);
  const nowISTDate = getISTDateString(now);
  const yesterdayISTDate = getISTDateString(new Date(now.getTime() - 24 * 60 * 60 * 1000));

  const timeStr = d
    .toLocaleTimeString('en-US', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    })
    .toUpperCase();

  if (itemISTDate === nowISTDate) {
    return timeStr;
  }
  if (itemISTDate === yesterdayISTDate) {
    return `Yest ${timeStr.replace(' AM', 'A').replace(' PM', 'P')}`;
  }
  return d.toLocaleDateString('en-US', {
    timeZone: 'Asia/Kolkata',
    month: 'short',
    day: 'numeric',
  });
}
