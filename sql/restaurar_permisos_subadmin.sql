-- Restaura los permisos anteriores de admin y subadmin.
-- Ejecutar en Supabase -> SQL Editor.
BEGIN;

DROP TRIGGER IF EXISTS proteger_roles_subadmin ON public.perfiles;
DROP FUNCTION IF EXISTS public.proteger_roles_subadmin();
DROP FUNCTION IF EXISTS public.gestionar_estado_vecino(uuid, text);

DROP POLICY IF EXISTS "administradores gestionan perfiles" ON public.perfiles;
DROP POLICY IF EXISTS "operadores gestionan perfiles" ON public.perfiles;
CREATE POLICY "operadores gestionan perfiles" ON public.perfiles
  FOR UPDATE USING (
    public.es_operador() AND rol <> 'admin'
  )
  WITH CHECK (
    public.es_operador() AND rol IN ('vecino', 'respondedor', 'subadmin')
  );

DROP POLICY IF EXISTS "administradores gestionan lugares" ON public.lugares_frecuentes;
DROP POLICY IF EXISTS "operadores ven lugares" ON public.lugares_frecuentes;
DROP POLICY IF EXISTS "operadores gestionan lugares" ON public.lugares_frecuentes;
CREATE POLICY "operadores gestionan lugares" ON public.lugares_frecuentes
  FOR ALL USING (public.es_operador())
  WITH CHECK (public.es_operador());

COMMIT;
