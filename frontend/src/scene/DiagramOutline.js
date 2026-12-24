// Intersecciones locales con el eje del trazo, independientes de zoom,
// grosor, marcadores y del motor que terminará pintando el diagrama.
function unit(x, y) {
    const length = Math.hypot(x, y);
    if (!Number.isFinite(length) || !length) {
        throw new RangeError("Dirección de conexión inválida.");
    }
    return Object.freeze({ x: x === 0 ? 0 : x / length, y: y === 0 ? 0 : y / length });
}

function hit(x, y, nx, ny) {
    return Object.freeze({ x, y, normal: unit(nx, ny) });
}

// Los polígonos del catálogo son convexos y horarios (Y crece hacia abajo).
// Cada lado que mira al rayo limita su avance. En un vértice compartido se
// suman las dos normales unitarias para obtener la bisectriz exterior.
function intersectPolygon(cx, cy, ray, points) {
    let nearest = Infinity;
    let nx = 0, ny = 0;
    for (let i = 0; i < points.length; i++) {
        const a = points[i], b = points[(i + 1) % points.length];
        const n = unit(b.y - a.y, a.x - b.x);
        const projection = ray.x * n.x + ray.y * n.y;
        if (projection <= 0) { continue; }
        const distance = ((a.x - cx) * n.x + (a.y - cy) * n.y) / projection;
        if (Math.abs(distance - nearest) < 1e-9) {
            nx += n.x;
            ny += n.y;
        } else if (distance < nearest) {
            nearest = distance;
            nx = n.x;
            ny = n.y;
        }
    }
    return hit(cx + nearest * ray.x, cy + nearest * ray.y, nx, ny);
}

function intersectCapsule(cx, cy, ray) {
    const straight = cx - cy;
    // La cápsula consta de dos rectas y dos semicírculos de radio cy.
    if (Math.abs(ray.x) * cy <= straight * Math.abs(ray.y)) {
        return hit(cx + cy * ray.x / Math.abs(ray.y), cy + Math.sign(ray.y) * cy, 0, ray.y);
    }
    const offset = Math.sign(ray.x) * straight;
    const t = offset * ray.x + Math.sqrt(Math.max(0, cy * cy - (offset * ray.y) ** 2));
    return hit(cx + t * ray.x, cy + t * ray.y, t * ray.x - offset, t * ray.y);
}

/** Desde el centro, en dirección (dx, dy). La normal unitaria apunta hacia fuera. */
export function intersectFigureOutline({ width, height, outline }, dx, dy) {
    const ray = unit(dx, dy);
    const cx = width / 2, cy = height / 2;
    switch (outline.kind) {
        case "polygon": return intersectPolygon(cx, cy, ray, outline.points);
        case "circle": return hit(cx + outline.radius * ray.x, cy + outline.radius * ray.y, ray.x, ray.y);
        case "rect": {
            if (outline.radius > 0) { return intersectCapsule(cx, cy, ray); }
            // Las dos barras de una llamada no forman parte del contorno.
            const tx = cx / Math.abs(ray.x), ty = cy / Math.abs(ray.y);
            const t = Math.min(tx, ty);
            const corner = Math.abs(tx - ty) < 1e-9;
            return hit(cx + t * ray.x, cy + t * ray.y,
                tx < ty || corner ? Math.sign(ray.x) : 0,
                ty < tx || corner ? Math.sign(ray.y) : 0);
        }
        default: throw new TypeError("Contorno de figura desconocido.");
    }
}
