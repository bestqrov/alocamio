// Read when the server runs, not when it is built: the map supplier can change without a new version of the app.
export const dynamic = 'force-dynamic';

export function GET() {
  return Response.json(
    {
      tiles: process.env.MAP_TILES_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      attribution: process.env.MAP_ATTRIBUTION || '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
    },
    { headers: { 'Cache-Control': 'public, max-age=300' } },
  );
}
