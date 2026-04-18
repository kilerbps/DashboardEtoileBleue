/**
 * Types de données métier — extraits de mockData.ts
 * Source unique pour les types utilisés dans tout le dashboard
 */

// ─── Types d'unité ──────────────────────────────────────────────────────────
export type UnitType = "police" | "pompier" | "medical";
export type UnitStatus = "available" | "en_intervention" | "en_patrouille" | "en_pause" | "hors_ligne";
export type SOSType = "video" | "audio";
export type InterventionStatus = "pending" | "triaged" | "assigned" | "en_route" | "on_scene" | "resolved" | "abandoned";
export type StructureType = "hopital" | "centre_sante" | "maternite" | "pharmacie" | "police" | "pompier" | "base_emu";
export type UrgencyCategory = "cardiaque" | "traumatisme" | "brulure" | "obstetrique" | "pediatrie" | "intoxication" | "psychiatrie" | "accident_route" | "agression" | "incendie" | "general";

// ─── Interfaces ─────────────────────────────────────────────────────────────

export interface Agent {
  id: string;
  firstName: string;
  lastName: string;
  grade: string;
  type: UnitType;
  phone: string;
  matricule: string;
  specialization: string;
  available: boolean;
  assignedUnitId: string | null;
  photoUrl?: string;
  dateJoined: Date;
}

export interface Unit {
  id: string;
  callsign: string;
  type: UnitType;
  status: UnitStatus;
  lat: number;
  lng: number;
  heading: number;
  agentName: string;
  battery: number;
  network: "4G" | "LTE" | "VSAT" | "3G";
  appVersion: string;
  tabletId: string;
  assignedAgentIds: string[];
  vehicleType?: string;
  vehiclePlate?: string;
  lastLocationUpdate?: string | null;
}

export interface SOSCall {
  id: string;
  citizenName: string;
  citizenAge: number;
  phone: string;
  lat: number;
  lng: number;
  type: SOSType;
  timestamp: Date;
  bloodType: string;
  emergencyContact: string;
  medicalHistory: string[];
  spamScore: number;
  status: InterventionStatus;
  recording?: CallRecording;
}

export interface CallRecording {
  id: string;
  callId: string;
  startTime: Date;
  endTime?: Date;
  duration: number;
  operatorName: string;
  audioUrl?: string;
  transcript?: string;
  isRecording: boolean;
}

export interface Structure {
  id: string;
  name: string;
  type: StructureType;
  lat: number;
  lng: number;
  address: string;
  phone: string;
  capacity: number;
  availableBeds?: number;
  operatingHours: string;
  specialties: UrgencyCategory[];
  equipment: string[];
  isOpen: boolean;
  contactPerson: string;
  rating?: number;
}

export interface Intervention {
  id: string;
  callId: string;
  citizenName: string;
  unitCallsign: string;
  unitType: UnitType;
  startTime: Date;
  endTime?: Date;
  status: InterventionStatus;
  responseTimeMin: number;
  location: string;
  report?: string;
  redirectedStructureId?: string;
}

// ─── Labels ─────────────────────────────────────────────────────────────────

export const urgencyCategoryLabels: Record<UrgencyCategory, string> = {
  cardiaque: "Cardiaque",
  traumatisme: "Traumatisme",
  brulure: "Brûlure",
  obstetrique: "Obstétrique",
  pediatrie: "Pédiatrie",
  intoxication: "Intoxication",
  psychiatrie: "Psychiatrie",
  accident_route: "Accident de la route",
  agression: "Agression",
  incendie: "Incendie",
  general: "Général",
};

// ─── Cell Tower (OpenCellID) ────────────────────────────────────────────────

export interface CellTower {
  lat: number;
  lng: number;
  mcc: number;
  mnc: number;
  lac: number;
  cellid: number;
  radio: string; // GSM, LTE, UMTS, CDMA, NR
  range: number; // estimated range in meters
  samples: number;
  averageSignalStrength: number;
}

export const structureTypeLabels: Record<StructureType, string> = {
  hopital: "Hôpital",
  centre_sante: "Centre de Santé",
  maternite: "Maternité",
  pharmacie: "Pharmacie",
  police: "Commissariat",
  pompier: "Caserne Protection Civile",
  base_emu: "Base EMU",
};
