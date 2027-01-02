# SellFolder Frontend — Documentación Oficial (`DOCUMENTACION_FRONT.md`)

> **Política Obligatoria de Privacidad y Seguridad (Leer antes de editar)**
>
> Este documento vive dentro del repositorio `front-sellfolder` y sirve como guía viva de la interfaz, despliegue en Cloudflare y configuraciones del frontend.
> Queda **ESTRICTAMENTE PROHIBIDO** incluir aquí:
> - Claves privadas, tokens, contraseñas, API keys, secretos o credenciales de ningún servicio.
> - IDs reales de cuentas cloud, correos personales, IPs privadas, UUIDs de tiendas/usuarios reales o URLs internas con datos privados.
> - Detalles técnicos explotables o trazas de error con rutas sensibles.
>
> **Qué SÍ debe documentarse:** arquitectura del frontend, configuración de Cloudflare Workers/PWA, flujos principales de pantalla, políticas de carga de medios/caché y registro de cambios de configuración relevantes.

---

## 1. Arquitectura y Despliegue (Cloudflare)

- **Framework:** Angular (componentes *standalone*, `ChangeDetectionStrategy.OnPush`, Signals y Signal Stores dedicados).
- **Alojamiento y despliegue automático:** **Cloudflare Workers (Static Assets)** conectado a la rama `main` de `front-sellfolder` (dominio público `sellfolder.com`).
- **Configuración de despliegue (`wrangler.jsonc`):**
  - Sirve los archivos compilados de Angular (`./dist/sellfolder-front/browser`) en modo SPA (`single-page-application`).
  - Activa el Worker (`worker/index.mjs`) **únicamente** en la ruta `/_media/*` (`run_worker_first: ["/_media/*"]`), de modo que la navegación normal y los archivos estáticos de la app no consumen ejecuciones del Worker.
  - Enlaza el almacén privado de archivos (`PHOTOS_BUCKET` → bucket privado en R2) para entrega directa desde la red de Cloudflare.

---

## 2. Entrega Privada de Fotos, Adjuntos y Resiliencia de Red

1. **Vía principal (`sellfolder.com/_media/*` — Worker `worker/index.mjs`):**
   - Las fotos de productos y adjuntos privados de ventas se cargan con enlaces temporales de corta vida (6 minutos) firmados por el backend con clave asimétrica (**ECDSA P-256**).
   - El Worker valida la firma y caducidad usando exclusivamente la **clave pública** de verificación (sin secretos guardados en el repositorio) y sirve el archivo desde caché de borde de Cloudflare + R2 con coste `0 €` de tráfico en el backend.
2. **Sonda rápida y respaldo automático (`DirectDeliveryService`, `PhotoService`, `SalesService`):**
   - En la primera carga de medios se verifica la conectividad directa con una petición `HEAD` sin descargar bytes de imagen.
   - Si una operadora o red llegara a bloquear la vía directa, la app activa automáticamente el **respaldo por el proxy autenticado de la API** con cola limitada (máximo 6 descargas simultáneas y cancelación automática al cambiar de pantalla).
   - Protegida ante cortes sin conexión (`navigator.onLine === false`) y con memoria adaptativa (15 min ante un fallo puntual, 6 h ante bloqueo persistente) para autorrecuperarse sola.
3. **Compresión local y caché privada:**
   - Las imágenes se comprimen en `<canvas>` en el propio dispositivo justo al seleccionarlas (antes de subirlas o enviarlas a la IA).
   - La caché local del navegador se particiona por usuario y tienda para acelerar recargas sin mezclar archivos entre cuentas distintas en un mismo ordenador compartido.

---

## 3. Pantallas y Módulos Principales (`src/app/`)

- **Shell y Navegación (`layout/`):** Barra lateral minimalista en escritorio, barra de navegación inferior fija en móvil (`Productos`, `Ventas`, `Envíos`), buscador global superior en píldora y panel de notificaciones con contador en vivo.
- **Catálogo (`features/catalog/catalog-home/`):** Filtro por defecto *Disponibles para apartar*, desplegable único de filtros, paginación por cursor con scroll infinito + botón de respaldo y tarjetas `4:5` sin bordes.
- **Detalle de Producto (`features/catalog/product-detail/`):** Pestañas de carpetas, acciones rápidas (*Apartar*, *Publicado*, *Descargar*, *Marcar vendido* con modal integrado), reordenamiento por arrastrar y soltar unificado (guardadas y pendientes), generación/regeneración con IA e indicaciones puntuales por prenda.
- **Ventas (`features/sales/`):** Listado paginado con filtro *Mis ventas*, buscador por SKU, reacción en 1 toque `✓ Excel`, tira horizontal deslizable con fotos de productos de cada lote, alta/edición por secciones y gestión de adjuntos privados.
- **Empaquetado y Envíos (`features/fulfillment/`):** Cola FIFO actualizada en tiempo real (SSE), vista previa de etiquetas PDF/imagen (`pdf.js`), impresión directa adaptada a móvil/PWA y tira horizontal de productos en lotes.
- **Gestión y PWA (`features/{notifications,trash,team,audit,settings}/`, `public/`):** Notificaciones Web Push (`sw.js`), papelera con restauración/borrado definitivo, gestión de equipo/permisos, actividad, configuración de IA e instalación PWA en Android, iOS, Windows y macOS.
- **Sesión persistente (`core/services/auth.service.ts` + `auth.interceptor.ts`):** Arranque instantáneo con snapshot local, renovación proactiva de sesión antes de expirar y cierre solo ante acción explícita (*Salir*) o revocación definitiva.

---

## 4. Validación Obligatoria y Registro de Configuraciones

- **Validación antes de subir a `main`:** Ejecutar `ng build` en `front/` y confirmar compilación limpia con `0` errores.
- **Registro de configuraciones relevantes:**
  - **2027-01-02 — Worker privado `/_media/*` + sonda inteligente + cola de respaldo:** Añadidos `wrangler.jsonc` (`run_worker_first: ["/_media/*"]` + binding R2) y `worker/index.mjs`, junto con `DirectDeliveryService`, gate de descubrimiento en `PhotoService`, cola de concurrencia con cancelación y descarga directa de adjuntos en `SalesService`.
