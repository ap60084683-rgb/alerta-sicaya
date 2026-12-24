-- Ejecutar UNA SOLA VEZ en Supabase -> SQL Editor
-- 1) Permite el rol 'subadmin' en perfiles
-- 2) Permite que 'subadmin' tenga las funciones del panel administrativo,
--    atienda reportes y vea la Red comunitaria con sus fotos
-- 3) Permite que los 'respondedor' vean fotos, lugar, peligro y precisión de alertas abiertas

-- 1. Actualizar restricción de rol en perfiles (si existe un CHECK constraint)
DO $$
DECLARE
  c_name text;
BEGIN
  SELECT conname INTO c_name
  FROM pg_constraint
  WHERE conrelid = 'public.perfiles'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) ILIKE '%rol%';
  IF c_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.perfiles DROP CONSTRAINT %I', c_name);
  END IF;
END $$;

ALTER TABLE public.perfiles
  ADD CONSTRAINT perfiles_rol_check CHECK (rol IN ('vecino', 'respondedor', 'subadmin', 'admin'));

-- 2. Función auxiliar de rol actual
CREATE OR REPLACE FUNCTION public.es_operador()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.perfiles
    WHERE id = auth.uid() AND estado = 'aprobado' AND rol IN ('admin', 'subadmin')
  );
$$;

CREATE OR REPLACE FUNCTION public.es_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.perfiles
    WHERE id = auth.uid() AND estado = 'aprobado' AND rol = 'admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.es_respondedor_o_operador()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.perfiles
    WHERE id = auth.uid() AND estado = 'aprobado' AND rol IN ('admin', 'subadmin', 'respondedor')
  );
$$;

-- 3. Políticas para que subadmin vea y actualice reportes, ubicaciones y lugares
DROP POLICY IF EXISTS "operadores ven reportes" ON public.reportes;
CREATE POLICY "operadores ven reportes" ON public.reportes
  FOR SELECT USING (public.es_operador());

DROP POLICY IF EXISTS "operadores actualizan reportes" ON public.reportes;
CREATE POLICY "operadores actualizan reportes" ON public.reportes
  FOR UPDATE USING (public.es_operador());

DROP POLICY IF EXISTS "operadores ven perfiles" ON public.perfiles;
CREATE POLICY "operadores ven perfiles" ON public.perfiles
  FOR SELECT USING (public.es_operador());

DROP POLICY IF EXISTS "subadmin gestiona vecinos" ON public.perfiles;
DROP POLICY IF EXISTS "operadores gestionan perfiles" ON public.perfiles;
DROP POLICY IF EXISTS "administradores gestionan perfiles" ON public.perfiles;
CREATE POLICY "administradores gestionan perfiles" ON public.perfiles
  FOR UPDATE USING (
    public.es_admin() AND rol <> 'admin'
  )
  WITH CHECK (
    public.es_admin() AND rol IN ('vecino', 'respondedor', 'subadmin')
  );

CREATE OR REPLACE FUNCTION public.gestionar_estado_vecino(p_id uuid, p_estado text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  rol_objetivo text;
BEGIN
  IF NOT public.es_operador() THEN
    RAISE EXCEPTION 'No tienes permiso para gestionar vecinos.';
  END IF;
  IF p_estado NOT IN ('aprobado', 'rechazado', 'suspendido') THEN
    RAISE EXCEPTION 'Estado no permitido.';
  END IF;

  SELECT rol INTO rol_objetivo FROM public.perfiles WHERE id = p_id;
  IF rol_objetivo IS NULL THEN
    RAISE EXCEPTION 'Perfil no encontrado.';
  END IF;
  IF rol_objetivo IN ('admin', 'subadmin') THEN
    RAISE EXCEPTION 'No puedes gestionar perfiles con ese rol.';
  END IF;

  UPDATE public.perfiles SET estado = p_estado WHERE id = p_id;
END;
$$;

-- El subadmin solo puede aprobar, rechazar, suspender o reactivar perfiles.
-- Este trigger impide que cambie roles o altere perfiles protegidos.
CREATE OR REPLACE FUNCTION public.proteger_roles_subadmin()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  soy_subadmin boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM public.perfiles
    WHERE id = auth.uid() AND estado = 'aprobado' AND rol = 'subadmin'
  ) INTO soy_subadmin;

  IF soy_subadmin AND (
    NEW.rol IS DISTINCT FROM OLD.rol
    OR OLD.rol IN ('admin', 'subadmin')
    OR NEW.rol = 'admin'
  ) THEN
    RAISE EXCEPTION 'Los subadministradores no pueden asignar roles ni modificar administradores.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS proteger_roles_subadmin ON public.perfiles;
CREATE TRIGGER proteger_roles_subadmin
BEFORE UPDATE ON public.perfiles
FOR EACH ROW
EXECUTE FUNCTION public.proteger_roles_subadmin();

DROP POLICY IF EXISTS "operadores ven ubicaciones vivas" ON public.ubicaciones_vivas;
CREATE POLICY "operadores ven ubicaciones vivas" ON public.ubicaciones_vivas
  FOR SELECT USING (public.es_operador());

DROP POLICY IF EXISTS "operadores ven respuestas" ON public.respuestas;
CREATE POLICY "operadores ven respuestas" ON public.respuestas
  FOR SELECT USING (public.es_operador());

DROP POLICY IF EXISTS "operadores gestionan lugares" ON public.lugares_frecuentes;
DROP POLICY IF EXISTS "operadores ven lugares" ON public.lugares_frecuentes;
CREATE POLICY "operadores ven lugares" ON public.lugares_frecuentes
  FOR SELECT USING (public.es_operador());

CREATE POLICY "administradores gestionan lugares" ON public.lugares_frecuentes
  FOR ALL USING (public.es_admin())
  WITH CHECK (public.es_admin());

-- 4. Permitir que respondedores y subadmin lean fotos del bucket 'evidencias'
DROP POLICY IF EXISTS "respondedores y operadores ven evidencias" ON storage.objects;
CREATE POLICY "respondedores y operadores ven evidencias" ON storage.objects
  FOR SELECT USING (
    bucket_id = 'evidencias' AND public.es_respondedor_o_operador()
  );

-- 5. Actualizar alertas_comunidad() para incluir foto_path, lugar, en_peligro, precision_m y ubicacion_manual
DROP FUNCTION IF EXISTS public.alertas_comunidad();
CREATE FUNCTION public.alertas_comunidad()
RETURNS TABLE (
  id uuid,
  tipo text,
  texto text,
  lat double precision,
  lng double precision,
  creado_en timestamptz,
  estado text,
  en_camino bigint,
  mi_estado text,
  gravedad text,
  lugar text,
  en_peligro boolean,
  precision_m double precision,
  ubicacion_manual boolean,
  foto_path text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT
    r.id,
    r.tipo,
    r.texto,
    r.lat,
    r.lng,
    r.creado_en,
    r.estado,
    (SELECT count(*) FROM public.respuestas res WHERE res.reporte_id = r.id AND res.estado IN ('en_camino', 'llegue')) AS en_camino,
    (SELECT res.estado FROM public.respuestas res WHERE res.reporte_id = r.id AND res.usuario_id = auth.uid() LIMIT 1) AS mi_estado,
    r.gravedad,
    r.lugar,
    r.en_peligro,
    r.precision_m,
    r.ubicacion_manual,
    r.foto_path
  FROM public.reportes r
  WHERE r.estado IN ('nuevo', 'en_proceso')
    AND public.es_respondedor_o_operador()
  ORDER BY r.creado_en DESC;
$$;
