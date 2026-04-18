-- Add new incident statuses for hospital transfer path
ALTER TYPE public.incident_status ADD VALUE IF NOT EXISTS 'en_route_hospital';
ALTER TYPE public.incident_status ADD VALUE IF NOT EXISTS 'arrived_hospital';