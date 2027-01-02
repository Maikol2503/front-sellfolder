# SellFolder Frontend — Sistema de Diseño, Colores y Reglas (`AGENTS.md`)

Este documento es de lectura y cumplimiento obligatorio para cualquier agente antes de crear o modificar componentes en `front/`. Define el sistema de diseño propio de **SellFolder**, su paleta oficial de variables CSS globales y las reglas UI/UX en escritorio y móvil.

---

## 0. Memoria Viva y Documentación Segura (`../CONTEXT.md` y `DOCUMENTACION_FRONT.md`) — OBLIGATORIO

Para no perder el contexto al cambiar de chat o de agente:
1. **Antes de empezar cualquier tarea**: Lee obligatoriamente **`../CONTEXT.md`** (`/Users/maikol2503/sellfolder/CONTEXT.md`) para conocer las últimas decisiones de diseño UI/UX y los cambios recientes en frontend y backend.
2. **Al finalizar cualquier cambio relevante**: Actualiza **`../CONTEXT.md`** registrando brevemente la fecha, el cambio realizado y las decisiones tomadas para que la siguiente sesión continúe exactamente desde ahí.
3. **Documentación oficial del frontend (`DOCUMENTACION_FRONT.md`)**: Cada vez que se añada o modifique una configuración, integración (Cloudflare/Worker/PWA) o módulo relevante del frontend, actualiza **`front/DOCUMENTACION_FRONT.md`** respetando estrictamente la política de cero datos sensibles (nunca escribir secretos, tokens, contraseñas, IDs reales de cuenta/tienda ni detalles explotables).

---

## 1. Reglas Fundamentales de Estilo

1. **Minimalismo y limpieza visual**:
   - Interfaces ligeras, aireadas y rápidas de escanear, sin ruido visual ni textos redundantes.
   - **Prohibido crear "dobles cajas"** (tarjetas con borde o sombra dentro de paneles que ya tienen borde o fondo).
   - Evitar líneas divisoras innecesarias, bordes duros y sombras pesadas.
2. **Uso exclusivo de variables CSS globales**:
   - Todos los componentes en `src/app/**` deben usar únicamente los tokens definidos en `:root` dentro de `src/styles.css` (`var(--bg-app)`, `var(--bg-card)`, `var(--brand)`, `var(--selected-bg)`, etc.).
   - **Prohibido hardcodear colores hexadecimales** de la paleta dentro de los componentes.
3. **Unificación visual entre PC y Móvil**:
   - La misma paleta, estética de tarjetas sin borde, buscador superior en píldora, filtros desplegables, botones de guardado en cabecera y formularios suaves aplican **tanto en modo escritorio (PC) como en modo móvil**, adaptando solo las columnas y el espaciado según el ancho de pantalla.
4. **Geometría en píldora y radios suaves**:
   - Botones (`.btn`), enlaces del menú lateral, buscador, chips de estado y barras de selección usan formato píldora (`var(--radius-pill)` = `999px`).
   - Tarjetas, bloques de contenido y modales usan radios suaves (`var(--radius-lg)` = `16px` a `var(--radius-xl)` = `24px`).
5. **Tipografía base**:
   - `'Google Sans', -apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif` con `-webkit-font-smoothing: antialiased`.

---

## 2. Paleta Oficial de Colores y Tokens Globales (`src/styles.css`)

### Superficies
| Variable CSS | Valor | Uso obligatorio |
| :--- | :--- | :--- |
| `--bg-app` | `#f8fafd` | Fondo exterior de la aplicación, sidebar en escritorio y barra superior (`topbar`). |
| `--bg-surface` | `#ffffff` | Lienzo principal de trabajo, hojas de contenido, modales, popovers e inputs enfocados. |
| `--bg-card` | `#f0f4f9` | Tarjetas (productos, fotos, papelera, notificaciones, invitados, actividad) e inputs suaves sin borde. |
| `--bg-card-hover` | `#dfe3e7` | Estado `:hover` sobre tarjetas `--bg-card`. |
| `--bg-subtle` | `#e9eef6` | Buscador global en reposo, campos secundarios (como indicaciones extra de IA) y chips neutros. |
| `--bg-hover` | `#eaeef5` | Estado `:hover` en ítems de navegación lateral y filas de menús contextuales. |
| `--bg-sidebar` | `#f8fafd` | Fondo del sidebar en escritorio (integrado con `--bg-app`, sin borde divisor derecho). |
| `--bg-media` | `#e3e8ef` | Fondo contenedor de miniaturas y placeholders de imagen mientras cargan. |

### Tipografía y Bordes
| Variable CSS | Valor | Uso obligatorio |
| :--- | :--- | :--- |
| `--text-primary` | `#1f1f1f` | Títulos, precios, códigos `#SKU`, texto principal e iconos primarios. |
| `--text-secondary` | `#444746` | Etiquetas de formulario, subtítulos, acciones secundarias e iconos de barra. |
| `--text-muted` | `#747775` | Metadatos, fechas, contadores y placeholders. |
| `--border-color` | `#dde3ea` | Bordes discretos en botones secundarios, menús flotantes e inputs estándar. |
| `--border-subtle` | `#edf2f7` | Separadores mínimos cuando son estrictamente necesarios. |
| `--border-outline` | `#747775` | Contornos puntuales de alto contraste en controles o chips. |

### Marca, Selección y Estados Semánticos
| Variable CSS | Valor | Uso obligatorio |
| :--- | :--- | :--- |
| `--brand` | `#0b57d0` | Azul principal de SellFolder: `.btn-primary`, checks activos, foco de inputs e indicadores primarios. |
| `--brand-hover` | `#0842a0` | Estado `:hover` de botones primarios `--brand`. |
| `--brand-soft` | `#d3e3fd` | Botones tonales / IA (`.btn-ai`), botón flotante `＋` (FAB) y avisos suaves. |
| `--brand-on-soft` | `#041e49` | Texto e iconos sobre fondos `--brand-soft`. |
| `--selected-bg` | `#c2e7ff` | Ítem activo en el sidebar, chip/filtro seleccionado y tarjeta de foto seleccionada. |
| `--selected-text` | `#001d35` | Texto e iconos sobre `--selected-bg`. |
| `--switch-active` | `#495579` | Controles e interruptores activos secundarios. |
| `--file-badge` | `#ea4335` | Icono distintivo de imagen en la cabecera de cada tarjeta de foto. |
| `--danger` / `--danger-soft` / `--danger-border` | `#b3261e` / `#fce8e6` / `#f9dedc` | Acciones destructivas (eliminar, papelera, vendido) y contadores urgentes. |
| `--warning` / `--warning-soft` / `--warning-border` | `#b06000` / `#fef7e0` / `#fde293` | Estado *Apartada*, alertas de duplicados o avisos de expiración. |
| `--success` / `--success-soft` / `--success-border` | `#146c2e` / `#e6f4ea` / `#ceead6` | Confirmaciones de guardado y estados disponibles/activos. |

### Radios y Elevaciones
| Variable CSS | Valor | Uso obligatorio |
| :--- | :--- | :--- |
| `--radius-sm` | `8px` | Inputs estándar compactos y elementos internos pequeños. |
| `--radius-md` | `12px` | Miniaturas internas e inputs minimalistas de formularios. |
| `--radius-lg` | `16px` | Tarjetas (`--bg-card`), lienzo principal en escritorio y bloques de sección. |
| `--radius-xl` | `24px` | Modales, hojas laterales (drawer móvil) y contenedores destacados. |
| `--radius-pill` | `999px` | Botones, buscador superior, ítems del sidebar, badges y filtros. |
| `--shadow-xs` | `0 1px 2px rgba(60, 64, 67, 0.08)` | Elevación mínima al hacer hover en botones primarios. |
| `--shadow-sm` | `0 1px 3px 0 rgba(60, 64, 67, 0.2), 0 4px 8px 3px rgba(60, 64, 67, 0.1)` | Buscador enfocado, botón `＋ Nuevo producto` en escritorio y popovers. |
| `--shadow-md` | `0 4px 16px rgba(60, 64, 67, 0.16)` | Menús flotantes, resultados de búsqueda desplegables y modales. |

---

## 3. Clases Globales Reutilizables (`src/styles.css`)

- **Botones**: `.btn`, `.btn-primary`, `.btn-brand`, `.btn-secondary`, `.btn-danger`, `.btn-ai`.
- **Formularios**: `.form-field`, `.input`, `.input-dup-warn`, `.dup-warn-msg`.
- **Superficies y etiquetas**: `.card`, `.badge`, `.badge-success`, `.badge-warning`, `.badge-danger`, `.badge-neutral`, `.group-publish-pill`.
- **Loaders minimalistas**: `.sf-spinner`, `.sf-spinner-dark`, `.sf-spinner-xs`, `.sf-spinner-lg`, `.sf-page-loader`.

---

## 4. Reglas de Layout y Componentes

- **Shell Principal, Sidebar y Topbar (`main-layout`, `sidebar`, `topbar`)**:
  - Escritorio: sidebar sobre `var(--bg-app)` sin `border-right`, `topbar` superior con buscador en píldora y `.dashboard-content` en `var(--bg-surface)` con `border-radius: var(--radius-lg)`.
  - Móvil (`<= 960px` / `980px`): vistas en blanco limpio **de borde a borde** sin marcos laterales grises; en `topbar` van `☰`, buscador central con resultados desplegables y, **a la derecha del buscador, el botón circular de Notificaciones** con su contador de no leídas.
  - Sidebar con ítems en píldora (`--selected-bg` activo) y opción de instalar PWA.
- **Catálogo (`catalog-home`)**:
  - Filtro inicial *Disponibles para apartar*, recogido junto al resto de filtros en un único botón circular de filtro con desplegable + etiqueta del filtro activo (tanto en PC como en móvil).
- **Tarjetas de Productos, Fotos y Papelera (`catalog-home`, `product-detail`, `trash`)**:
  - Tarjetas `var(--bg-card)` (`16px`) sin borde ni sombra; estado seleccionado `var(--selected-bg)`.
  - Fotos en contenedor vertical `aspect-ratio: 4 / 5` (`object-fit: cover`, sin deformar la imagen), 2 columnas en móvil y `auto-fill` en PC.
  - Cabecera superior en cada foto con `--file-badge`, clic en la barra superior para seleccionar sin abrir la foto y menú `⋮` (*Seleccionar*, *Mover a* si hay más carpetas, *Eliminar* / *Restaurar*).
- **Detalle de Producto (`product-detail`)**:
  - Barra superior `.garment-topbar` con `←`, `#código`, menú `⋮` y **botones `Guardar` y `Guardar y salir` siempre arriba del todo tanto en PC como en móvil**.
  - Viñetas de carpetas arriba con botón `＋` al lado; barra de acciones de carpeta con *Apartar* (circulito gris vacío si está libre), *Publicado*, *＋ Agregar fotos* y *Descargar*.
  - 2 columnas en PC (fotos izquierda, formulario derecha); en móvil, fotos arriba y formulario siempre abajo del todo.
  - Botón `✨ Generar título y descripción con IA` / `✨ Regenerar con IA` + campo `.ai-extra-input` para indicaciones puntuales de esa prenda.
  - En Drag & Drop de escritorio, diferir mutaciones en `dragstart` con `requestAnimationFrame`.
- **PWA**: `public/icon-192.png` y `public/icon-512.png` con fondo transparente; `public/apple-touch-icon.png` con fondo `#ffffff` sólido; notificaciones Web Push en `public/sw.js`.

---

## 5. Convenciones Generales

- **Terminología**: Usar siempre **Producto** (`product`) y **Carpeta** (`folder`).
- **Verificación**: Ejecutar `ng build` antes de cerrar cualquier cambio en `front/`.
