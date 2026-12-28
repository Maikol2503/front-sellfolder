---
description: Reglas obligatorias del Sistema de Diseño UI/UX de SellFolder, variables CSS globales y convenciones del frontend.
---

# SellFolder Frontend — Sistema de Diseño y Reglas para el Agente (`AGENTS.md`)

Este archivo define la identidad visual propia de SellFolder, su paleta oficial de colores y las reglas de interfaz que **siempre** deben respetarse antes de crear o modificar cualquier componente en `front/`.

---

## 1. Filosofía Visual de SellFolder

1. **Minimalismo y aire visual**: Interfaces limpias, ligeras, rápidas de escanear y sin recarga visual. Evitar bordes gruesos, sombras pesadas, líneas divisoras innecesarias, textos redundantes o "dobles cajas" (paneles con borde dentro de otros paneles con borde).
2. **Prohibido hardcodear colores de paleta en componentes**: Todos los componentes Angular deben usar exclusivamente las **variables CSS globales** definidas en `:root` dentro de `src/styles.css` (`var(--bg-app)`, `var(--bg-card)`, `var(--brand)`, `var(--selected-bg)`, etc.). No introducir hexadecimales sueltos en los estilos de cada componente.
3. **Botones y controles en píldora**: Los botones (`.btn`), pestañas de filtro, buscadores y barras de selección usan bordes redondeados tipo píldora (`var(--radius-pill)` = `999px`), mientras que las tarjetas y hojas contenedoras usan radios suaves (`16px` a `24px`).

---

## 2. Paleta Oficial de Colores (Variables Globales en `src/styles.css`)

| Variable CSS | Valor Hex | Uso en la Interfaz |
| :--- | :--- | :--- |
| `--bg-app` | `#f8fafd` | Fondo exterior del shell, sidebar de escritorio y barra superior móvil. |
| `--bg-surface` | `#ffffff` | Lienzo principal redondeado, hojas de contenido, modales y menús desplegables. |
| `--bg-card` | `#f0f4f9` | Superficie de tarjetas (productos, fotos, notificaciones, actividad), barras de selección e inputs suaves en móvil. |
| `--bg-card-hover` | `#dfe3e7` | Estado `:hover` sobre tarjetas `--bg-card`. |
| `--bg-subtle` | `#e9eef6` | Barra de búsqueda en píldora, grupos de pestañas/filtros y chips neutros. |
| `--bg-hover` | `#eaeef5` | Estado `:hover` en filas de menú y navegación lateral. |
| `--bg-sidebar` | `#f8fafd` | Fondo del sidebar en escritorio (integrado con `--bg-app`, sin `border-right`). |
| `--bg-media` | `#e3e8ef` | Fondo placeholder de contenedores de miniaturas e imágenes. |
| `--text-primary` | `#1f1f1f` | Texto principal, títulos e iconos primarios. |
| `--text-secondary` | `#444746` | Texto secundario, etiquetas de formulario e iconos de acción. |
| `--text-muted` | `#747775` | Metadatos, contadores, fechas y placeholders. |
| `--border-color` | `#dde3ea` | Bordes discretos de popovers, menús contextuales e inputs de escritorio. |
| `--border-subtle` | `#edf2f7` | Separadores mínimos cuando son estrictamente necesarios. |
| `--border-outline` | `#747775` | Chips o botones secundarios con contorno sutil. |
| `--brand` | `#0b57d0` | Azul primario de SellFolder: botones principales (`.btn-primary`), enlaces activos, checks y sliders. |
| `--brand-hover` | `#0842a0` | Hover de botones primarios `--brand`. |
| `--brand-soft` | `#d3e3fd` | Botón flotante `＋` (FAB), botones tonales/IA y banners informativos suaves. |
| `--brand-on-soft` | `#041e49` | Texto o icono sobre fondos `--brand-soft`. |
| `--selected-bg` | `#c2e7ff` | Píldora activa del sidebar, filtro activo y tarjeta de foto/ítem seleccionada. |
| `--selected-text` | `#001d35` | Texto e iconos sobre `--selected-bg`. |
| `--file-badge` | `#ea4335` | Icono coral/rojo de imagen en la cabecera de las tarjetas de foto. |
| `--danger` / `--danger-soft` | `#b3261e` / `#fce8e6` | Acciones destructivas (eliminar, papelera, vendido). |
| `--warning` / `--warning-soft` | `#b06000` / `#fef7e0` | Estado *Apartada*, avisos de contenido duplicado o expiración próxima. |
| `--success` / `--success-soft` | `#146c2e` / `#e6f4ea` | Confirmaciones de guardado y carpetas libres. |

---

## 3. Patrones de Layout y Componentes (Unificados en PC y Móvil)

> **Regla clave**: Todos los patrones minimalistas de tarjetas, filtros, buscador superior, menús `⋮` y formularios suaves aplican **tanto en modo escritorio (PC) como en modo móvil**, adaptando únicamente el número de columnas según el ancho de pantalla.

### Shell Principal y Navegación (`main-layout`, `sidebar`, `topbar`)
- **Escritorio (`> 980px`)**: El sidebar descansa sobre `var(--bg-app)` sin línea divisoria (`border-right: none`), arriba se muestra la barra superior global (`topbar`) sobre `var(--bg-app)` con el buscador, y debajo `.dashboard-content` actúa como un lienzo blanco redondeado (`background: var(--bg-surface); border-radius: var(--radius-lg)`).
- **Móvil (`<= 980px`)**: Las vistas (`Productos`, `Papelera`, `Notificaciones`, `Invitados`, `Actividad`, `Configuración`) van en blanco limpio **de borde a borde**, sin marcos ni paddings grises sobrantes a los lados.
- **Sidebar**: Enlaces en formato píldora (`border-radius: 999px`) con ruta activa en `var(--selected-bg)` (`#c2e7ff`). Botón `＋ Nuevo producto` blanco elevado (`var(--shadow-sm)`, `16px`) en escritorio, y tonal `var(--brand-soft)` en el drawer móvil (`border-radius: 0 24px 24px 0`).
- **Buscador global (`topbar`)**: Presente en la barra superior tanto en PC como en móvil, en píldora `var(--bg-subtle)` (`#e9eef6`) sin borde; al enfocar pasa a `var(--bg-surface)` con `var(--shadow-sm)` y despliega debajo un panel modal con resultados directos.

### Catálogo de Productos (`catalog-home`)
- Filtro principal por defecto: **Disponibles para apartar** (sin duplicar un filtro "Disponibles" genérico ni repetir barra de búsqueda dentro del catálogo).
- **En PC y móvil**: Los filtros se recogen en un único botón circular de icono de filtro con menú desplegable, acompañado a la izquierda por la etiqueta del filtro activo.
- Botón flotante `＋` (FAB) abajo a la derecha en móvil (`58x58px`, `border-radius: 18px`, `background: var(--brand-soft)`, `color: var(--brand)`).

### Tarjetas de Productos, Fotos y Papelera (`product-detail`, `trash`, `catalog-home`)
- **Contenedor de tarjeta (PC y móvil)**: `background: var(--bg-card)` (`#f0f4f9`), `border-radius: 16px`, `border: none`, sin sombras.
- **Selección**: Al seleccionar una tarjeta de foto, todo el fondo de la tarjeta pasa a `var(--selected-bg)` (`#c2e7ff`) con texto `var(--selected-text)`. La barra de acciones de selección múltiple usa también una píldora clara `var(--bg-card)`.
- **Estructura de tarjeta de foto (PC y móvil)**:
  - Cuadrícula `auto-fill` en PC y **2 columnas** en móvil (`<= 980px`).
  - Miniatura interna con `border-radius: 10px`, `width: 100%; height: auto; aspect-ratio: 4 / 5;` (vertical, sin estirar ni deformar la foto).
  - Mini-cabecera encima de cada foto con icono `--file-badge`, nombre corto (`Portada`, `Foto 2`, `#código`), **clic en la barra superior de la tarjeta (sin tocar la foto) para seleccionar/deseleccionar**, y botón `⋮` con menú contextual (*Seleccionar*, *Mover a* —solo si existen otras carpetas—, y *Eliminar* / *Restaurar*).

### Detalle de Producto (`product-detail`) y Formularios (`team`, `audit`, `notifications`, `settings`)
- **Cabecera y viñetas (PC y móvil)**:
  - Cabecera limpia con `←`, `#código` editable y menú `⋮` para acciones globales (sin cartel verde redundante de "Disponible" ni cajas exteriores con borde).
  - **Viñetas de carpetas** (`Carpeta 1`, `Carpeta 2`, y botón `＋` al lado) arriba sobre `var(--bg-card)`, fundiéndose con la superficie blanca inferior.
  - Barra de carpeta con chips suaves: **Apartar** (con circulito gris vacío cuando está libre), **Publicado**, **＋ Agregar fotos** (en PC; FAB `＋` en móvil) y **Descargar**.
- **Disposición y campos**:
  - En PC: 2 columnas limpias (fotos a la izquierda, formulario minimalista a la derecha). En móvil (`<= 980px`): fotos arriba y formulario de detalles **siempre abajo del todo**.
  - En todas las pantallas (`product-detail`, `team`, `audit`, `notifications`, `settings`), evitar paneles con borde/sombra ("doble caja"): usar inputs suaves en `var(--bg-card)` sin bordes duros y bloques/tarjetas independientes en `var(--bg-card)` con `border-radius: 16px`.
- **Drag & Drop en escritorio**: No mutar `transform`/`opacity` síncronamente dentro de `dragstart` (diferir con `requestAnimationFrame`) y no bloquear el arrastre nativo de `<img>` en `SecureImgComponent`.

---

## 4. Convenciones Generales
- **Terminología oficial**: Usar siempre **Producto** (`product`) y **Carpeta** (`folder`), nunca *Prenda* ni *Grupo*.
- **Verificación**: Antes de dar por terminado un cambio en `front/`, ejecutar `ng build` y comprobar que termina sin errores.
