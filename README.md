# Plan de arranque del semestre

Aplicación web para planificar el inicio de semestre del Área Hotelería, Turismo y Gastronomía,
INACAP Sede Maipú. Cronograma tipo carta Gantt y tablero por estado, editable por varias personas
a la vez.

- Frontend: HTML, CSS y JavaScript sin framework, publicado en GitHub Pages.
- Datos y acceso: Supabase (Postgres + Auth + Realtime).
- Ingreso por enlace mágico al correo, sin contraseñas.

## Archivos

| Archivo | Para qué sirve |
|---|---|
| `index.html` | Estructura y estilos de la página |
| `app.js` | Lógica: calendario, arrastre de barras, tablero, guardado |
| `config.js` | Dirección y clave pública del proyecto Supabase |
| `supabase.sql` | Tablas, permisos y carga inicial de las 12 tareas |

## Puesta en marcha

### 1. Crear el proyecto en Supabase

1. Entrar a <https://supabase.com> y crear una cuenta (el plan gratuito alcanza de sobra).
2. **New project**. Anotar la contraseña de la base de datos y elegir la región más cercana
   (South America / São Paulo).
3. Esperar a que el proyecto termine de crearse, un par de minutos.

### 2. Crear las tablas

1. En el menú lateral, **SQL Editor** → **New query**.
2. Pegar el contenido completo de `supabase.sql` y pulsar **Run**.
3. Antes de ejecutarlo, agregar en el bloque `insert into public.permitidos` los correos del
   equipo, **en minúsculas**. Solo esos correos podrán entrar.

Para sumar a alguien más adelante, en **Table Editor → permitidos → Insert row**.

### 3. Copiar las claves

1. **Project Settings → Data API** y copiar **Project URL**.
2. **Project Settings → API Keys** y copiar la **Publishable key** (empieza con `sb_publishable_`).
   En proyectos antiguos esta clave se llamaba `anon public`; cumple la misma función.
3. Pegar ambas en `config.js`.

La clave publicable está pensada para ir en el navegador y no es un secreto: lo que protege los
datos son las políticas RLS que creó `supabase.sql`. Quien no esté en `permitidos` no ve ni una
fila, aunque tenga la clave. La **Secret key** de esa misma pantalla no va en ningún archivo: esa
se salta todas las políticas.

### 4. Publicar en GitHub Pages

```bash
git init
git add .
git commit -m "Plan de arranque del semestre"
git branch -M main
git remote add origin https://github.com/cotarro/plan-semestre.git
git push -u origin main
```

En GitHub: **Settings → Pages → Source: Deploy from a branch → main / (root) → Save**.
A los pocos minutos queda publicada en:

```
https://cotarro.github.io/plan-semestre/
```

### 5. Autorizar esa dirección en Supabase

En **Authentication → URL Configuration**:

- **Site URL**: `https://cotarro.github.io/plan-semestre/`
- **Redirect URLs**: agregar la misma dirección.

Sin este paso el enlace del correo lleva a una página en blanco.

### 6. Probar

Abrir la dirección, escribir el correo y pulsar **Enviarme el enlace**. El correo llega en uno o
dos minutos; hay que abrirlo **en el mismo dispositivo** donde se pidió.

## Imprimir y agendar

**Imprimir.** El botón *Imprimir* saca el cronograma completo en una hoja A4 horizontal, con el
logo y la identificación del área. En la impresión se ocultan los botones, los filtros y el
tablero; las fechas pasan a escala semanal (se rotula cada lunes) y los nombres de tarea se
muestran completos. Respeta los filtros de área activos en pantalla.

**Agendar en Teams u Outlook.** El botón *Agenda .ics* descarga las tareas visibles como archivo
de calendario. Cada tarea queda como evento de día completo, del inicio al término, con el área,
el estado, el responsable y las notas en la descripción.

Para importarlo: Outlook web → **Calendario** → **Agregar calendario** → **Cargar desde archivo**
→ elegir el .ics y la agenda de destino. El calendario de Teams es el mismo de Outlook, así que
los eventos aparecen en los dos.

Conviene importarlo a un calendario aparte (por ejemplo "Plan de arranque") y no al personal: si
después cambian las fechas, se borra ese calendario y se vuelve a importar, sin tocar el resto de
los compromisos.

## Detalles que conviene saber

- **Correos de prueba.** Supabase envía unos pocos correos por hora en el plan gratuito. Para uso
  real con todo el equipo, en **Authentication → Emails** se puede conectar un proveedor SMTP
  propio (el correo institucional, por ejemplo).
- **Edición simultánea.** Si dos personas mueven la misma tarea al mismo tiempo, gana la última en
  guardar. Para un equipo de este tamaño no vale la pena complicarlo más.
- **Rango de fechas.** Está fijo entre el 1 de diciembre de 2026 y el 7 de febrero de 2027, en las
  constantes `START` y `END` al inicio de `app.js`. Para el siguiente semestre basta cambiar esas
  dos líneas.
- **Áreas y estados.** También se definen al inicio de `app.js`, en los arreglos `AREAS` y
  `ESTADOS`. Si se agrega un área, hay que agregarle su color en el bloque `:root` de `index.html`.

## Qué falta si se quiere llevar más lejos

- Historial de cambios: quién movió qué y cuándo.
- Dependencias entre tareas, para que al mover el cambio de suelo se corran solas las que dependen
  de él.
- Exportar a Excel para los informes que pide la dirección.
- Que el .ics actualice los eventos ya importados en vez de duplicarlos.
