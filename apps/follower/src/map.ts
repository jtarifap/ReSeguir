import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

export interface MapMarker { id: string; label: string; lat: number; lng: number }

export class MapView {
  private map: L.Map;
  private markers = new Map<string, L.CircleMarker>();

  constructor(el: HTMLElement) {
    this.map = L.map(el).setView([40.4, -3.7], 6);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(this.map);
  }

  setMarker(m: MapMarker) {
    const pos: L.LatLngExpression = [m.lat, m.lng];
    const existing = this.markers.get(m.id);
    if (existing) { existing.setLatLng(pos); return; }
    // circleMarker evita el problema de iconos por defecto de Leaflet con bundlers
    const marker = L.circleMarker(pos, { radius: 9 }).bindTooltip(m.label, { permanent: true });
    marker.addTo(this.map);
    this.markers.set(m.id, marker);
  }

  removeMarker(id: string) {
    this.markers.get(id)?.remove();
    this.markers.delete(id);
  }

  centerOn(id: string) {
    const m = this.markers.get(id);
    if (m) this.map.setView(m.getLatLng(), 16);
  }

  fitMarkers() {
    if (this.markers.size === 0) return;
    const points = [...this.markers.values()].map((m) => m.getLatLng());
    if (points.length === 1) {
      this.map.setView(points[0], 14);
      return;
    }
    this.map.fitBounds(L.latLngBounds(points), { padding: [50, 50], maxZoom: 14 });
  }

  invalidateSize() {
    this.map.invalidateSize({ pan: false });
  }
}
