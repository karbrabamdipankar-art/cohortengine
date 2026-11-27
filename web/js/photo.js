// Photo helpers: GPS position, shrink + stamp (batch, day, date/time, location), thumbnail.

/** Resolves { lat, lng, accuracy } or null (no permission / no signal / timeout). */
export function getPosition(timeout = 12000) {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6), accuracy: Math.round(p.coords.accuracy) }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout, maximumAge: 60000 }
    );
  });
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('This file is not a photo the browser can read.')); };
    img.src = url;
  });
}

/**
 * Shrinks the photo (max 1600 px), burns a stamp into the bottom (lines: array of strings),
 * and makes a small thumbnail that fits in one spreadsheet cell.
 * Returns { data: base64 JPEG (no prefix), thumb: data URL, width, height }.
 */
export async function processPhoto(file, lines) {
  const img = await loadImage(file);
  const max = 1600;
  const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * scale);
  const h = Math.round(img.naturalHeight * scale);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, w, h);

  // Stamp: dark band with white text, sized to the image.
  const fs = Math.max(14, Math.round(w / 55));
  const pad = Math.round(fs * 0.6);
  const band = lines.length * (fs + 6) + pad * 2;
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(0, h - band, w, band);
  ctx.fillStyle = '#fff';
  ctx.font = `600 ${fs}px system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif`;
  ctx.textBaseline = 'top';
  lines.forEach((t, i) => ctx.fillText(t, pad, h - band + pad + i * (fs + 6), w - pad * 2));

  const data = c.toDataURL('image/jpeg', 0.82).split(',')[1];

  // Thumbnail ≤ ~40k characters so it fits in one Google Sheets cell.
  const tw = 360;
  const th = Math.round((h / w) * tw);
  const t = document.createElement('canvas');
  t.width = tw; t.height = th;
  t.getContext('2d').drawImage(c, 0, 0, tw, th);
  let q = 0.7;
  let thumb = t.toDataURL('image/jpeg', q);
  while (thumb.length > 40000 && q > 0.25) { q -= 0.1; thumb = t.toDataURL('image/jpeg', q); }
  if (thumb.length > 44000) thumb = '';
  return { data, thumb, width: w, height: h };
}

export function stampLines({ batchCode, dayNo, days, centre, position }) {
  const now = new Date();
  const when = now.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }) + ' IST';
  const where = position ? `${position.lat.toFixed(5)}, ${position.lng.toFixed(5)} (±${position.accuracy} m)` : 'location not available';
  return [`${batchCode} · Day ${dayNo}${days ? '/' + days : ''} · ${centre}`, `${when} · ${where} · CohortEngine`];
}
