// ------------------------------------------------------------------
//  Vul hier je eigen Supabase-gegevens in (Supabase > Project Settings > API).
//  De "publishable" / "anon" sleutel mag openbaar zijn: de database is
//  beveiligd met de regels uit supabase/schema.sql.
// ------------------------------------------------------------------
export const SUPABASE_URL = 'https://fqrahjovljxagspzqtzs.supabase.co';
export const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZxcmFoam92bGp4YWdzcHpxdHpzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU4NzM3MzksImV4cCI6MjExMTQ0OTczOX0.xPhO7DDbvHQXR56rMYVHfUeKg3Ga6_JbDDzdpCE0Ig4';

// Alleen e-mailadressen met dit domein kunnen inloggen (wordt ook in de database gecontroleerd)
export const ALLOWED_DOMAIN = 'overdevestadviseurs.nl';

// Links naar jullie socials (worden getoond bij "Volg Overdevest")
export const LINKEDIN_URL = 'https://www.linkedin.com/company/overdevestadviseurs/';
export const INSTAGRAM_URL = 'https://www.instagram.com/overdevestadviseurs/';
