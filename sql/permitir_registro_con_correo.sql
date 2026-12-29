-- Ejecutar una sola vez en Supabase -> SQL Editor.
-- Permite que los nuevos perfiles usen correo como identificador sin registrar DNI.
-- Los DNI existentes no se modifican.
ALTER TABLE public.perfiles
  ALTER COLUMN dni DROP NOT NULL;
