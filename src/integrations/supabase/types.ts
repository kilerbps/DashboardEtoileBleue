export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.4"
  }
  public: {
    Tables: {
      active_rescuers: {
        Row: {
          accuracy: number | null
          battery: number | null
          heading: number | null
          id: string
          lat: number
          lng: number
          speed: number | null
          status: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          accuracy?: number | null
          battery?: number | null
          heading?: number | null
          id?: string
          lat: number
          lng: number
          speed?: number | null
          status?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          accuracy?: number | null
          battery?: number | null
          heading?: number | null
          id?: string
          lat?: number
          lng?: number
          speed?: number | null
          status?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      api_access_logs: {
        Row: {
          api_key_id: string | null
          created_at: string
          endpoint: string
          id: string
          ip_address: string | null
          method: string
          partner_id: string | null
          records_returned: number | null
          response_time_ms: number | null
          status_code: number
          user_agent: string | null
        }
        Insert: {
          api_key_id?: string | null
          created_at?: string
          endpoint: string
          id?: string
          ip_address?: string | null
          method?: string
          partner_id?: string | null
          records_returned?: number | null
          response_time_ms?: number | null
          status_code?: number
          user_agent?: string | null
        }
        Update: {
          api_key_id?: string | null
          created_at?: string
          endpoint?: string
          id?: string
          ip_address?: string | null
          method?: string
          partner_id?: string | null
          records_returned?: number | null
          response_time_ms?: number | null
          status_code?: number
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "api_access_logs_api_key_id_fkey"
            columns: ["api_key_id"]
            isOneToOne: false
            referencedRelation: "api_keys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "api_access_logs_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "api_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      api_data_catalog: {
        Row: {
          available_fields: Json
          category_code: string
          category_label: string
          created_at: string
          default_filters: Json | null
          description: string | null
          display_order: number
          id: string
          is_active: boolean
          source_table: string
        }
        Insert: {
          available_fields?: Json
          category_code: string
          category_label: string
          created_at?: string
          default_filters?: Json | null
          description?: string | null
          display_order?: number
          id?: string
          is_active?: boolean
          source_table: string
        }
        Update: {
          available_fields?: Json
          category_code?: string
          category_label?: string
          created_at?: string
          default_filters?: Json | null
          description?: string | null
          display_order?: number
          id?: string
          is_active?: boolean
          source_table?: string
        }
        Relationships: []
      }
      api_key_scopes: {
        Row: {
          api_key_id: string
          created_at: string
          filters: Json | null
          id: string
          scope: string
        }
        Insert: {
          api_key_id: string
          created_at?: string
          filters?: Json | null
          id?: string
          scope: string
        }
        Update: {
          api_key_id?: string
          created_at?: string
          filters?: Json | null
          id?: string
          scope?: string
        }
        Relationships: [
          {
            foreignKeyName: "api_key_scopes_api_key_id_fkey"
            columns: ["api_key_id"]
            isOneToOne: false
            referencedRelation: "api_keys"
            referencedColumns: ["id"]
          },
        ]
      }
      api_keys: {
        Row: {
          created_at: string
          created_by: string | null
          environment: string
          expires_at: string | null
          id: string
          is_active: boolean
          key_hash: string
          key_prefix: string
          label: string
          last_used_at: string | null
          partner_id: string
          rate_limit_per_day: number
          rate_limit_per_hour: number
          rate_limit_per_minute: number
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          environment?: string
          expires_at?: string | null
          id?: string
          is_active?: boolean
          key_hash: string
          key_prefix: string
          label?: string
          last_used_at?: string | null
          partner_id: string
          rate_limit_per_day?: number
          rate_limit_per_hour?: number
          rate_limit_per_minute?: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          environment?: string
          expires_at?: string | null
          id?: string
          is_active?: boolean
          key_hash?: string
          key_prefix?: string
          label?: string
          last_used_at?: string | null
          partner_id?: string
          rate_limit_per_day?: number
          rate_limit_per_hour?: number
          rate_limit_per_minute?: number
        }
        Relationships: [
          {
            foreignKeyName: "api_keys_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "api_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      api_partners: {
        Row: {
          contact_email: string | null
          contact_name: string | null
          contact_phone: string | null
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          is_active: boolean
          name: string
          organization_type: string
          updated_at: string
        }
        Insert: {
          contact_email?: string | null
          contact_name?: string | null
          contact_phone?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          is_active?: boolean
          name: string
          organization_type?: string
          updated_at?: string
        }
        Update: {
          contact_email?: string | null
          contact_name?: string | null
          contact_phone?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          is_active?: boolean
          name?: string
          organization_type?: string
          updated_at?: string
        }
        Relationships: []
      }
      blocked_users: {
        Row: {
          blocked_at: string
          blocked_by: string
          call_id: string | null
          citizen_id: string
          created_at: string
          duration_hours: number
          expires_at: string
          id: string
          incident_id: string | null
          is_active: boolean
          notes: string | null
          reason: string
        }
        Insert: {
          blocked_at?: string
          blocked_by: string
          call_id?: string | null
          citizen_id: string
          created_at?: string
          duration_hours?: number
          expires_at: string
          id?: string
          incident_id?: string | null
          is_active?: boolean
          notes?: string | null
          reason?: string
        }
        Update: {
          blocked_at?: string
          blocked_by?: string
          call_id?: string | null
          citizen_id?: string
          created_at?: string
          duration_hours?: number
          expires_at?: string
          id?: string
          incident_id?: string | null
          is_active?: boolean
          notes?: string | null
          reason?: string
        }
        Relationships: []
      }
      call_history: {
        Row: {
          agora_token: string | null
          agora_uid: number | null
          answered_at: string | null
          call_type: Database["public"]["Enums"]["call_type"]
          caller_lat: number | null
          caller_lng: number | null
          caller_name: string | null
          caller_phone: string | null
          channel_name: string
          citizen_id: string | null
          commune: string | null
          created_at: string
          duration_seconds: number | null
          ended_at: string | null
          ended_by: string | null
          has_video: boolean | null
          id: string
          incident_id: string | null
          location: Json | null
          notes: string | null
          operator_id: string | null
          province: string | null
          role: string | null
          started_at: string
          status: Database["public"]["Enums"]["call_status"]
          triage_data: Json | null
          ville: string | null
        }
        Insert: {
          agora_token?: string | null
          agora_uid?: number | null
          answered_at?: string | null
          call_type?: Database["public"]["Enums"]["call_type"]
          caller_lat?: number | null
          caller_lng?: number | null
          caller_name?: string | null
          caller_phone?: string | null
          channel_name: string
          citizen_id?: string | null
          commune?: string | null
          created_at?: string
          duration_seconds?: number | null
          ended_at?: string | null
          ended_by?: string | null
          has_video?: boolean | null
          id?: string
          incident_id?: string | null
          location?: Json | null
          notes?: string | null
          operator_id?: string | null
          province?: string | null
          role?: string | null
          started_at?: string
          status?: Database["public"]["Enums"]["call_status"]
          triage_data?: Json | null
          ville?: string | null
        }
        Update: {
          agora_token?: string | null
          agora_uid?: number | null
          answered_at?: string | null
          call_type?: Database["public"]["Enums"]["call_type"]
          caller_lat?: number | null
          caller_lng?: number | null
          caller_name?: string | null
          caller_phone?: string | null
          channel_name?: string
          citizen_id?: string | null
          commune?: string | null
          created_at?: string
          duration_seconds?: number | null
          ended_at?: string | null
          ended_by?: string | null
          has_video?: boolean | null
          id?: string
          incident_id?: string | null
          location?: Json | null
          notes?: string | null
          operator_id?: string | null
          province?: string | null
          role?: string | null
          started_at?: string
          status?: Database["public"]["Enums"]["call_status"]
          triage_data?: Json | null
          ville?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "call_history_incident_id_fkey"
            columns: ["incident_id"]
            isOneToOne: false
            referencedRelation: "incidents"
            referencedColumns: ["id"]
          },
        ]
      }
      call_queue: {
        Row: {
          abandoned_at: string | null
          answered_at: string | null
          assigned_at: string | null
          assigned_operator_id: string | null
          call_id: string | null
          caller_lat: number | null
          caller_lng: number | null
          caller_name: string | null
          caller_phone: string | null
          category: string | null
          channel_name: string
          completed_at: string | null
          created_at: string
          estimated_wait_seconds: number | null
          id: string
          incident_id: string | null
          notes: string | null
          priority: string
          status: string
        }
        Insert: {
          abandoned_at?: string | null
          answered_at?: string | null
          assigned_at?: string | null
          assigned_operator_id?: string | null
          call_id?: string | null
          caller_lat?: number | null
          caller_lng?: number | null
          caller_name?: string | null
          caller_phone?: string | null
          category?: string | null
          channel_name: string
          completed_at?: string | null
          created_at?: string
          estimated_wait_seconds?: number | null
          id?: string
          incident_id?: string | null
          notes?: string | null
          priority?: string
          status?: string
        }
        Update: {
          abandoned_at?: string | null
          answered_at?: string | null
          assigned_at?: string | null
          assigned_operator_id?: string | null
          call_id?: string | null
          caller_lat?: number | null
          caller_lng?: number | null
          caller_name?: string | null
          caller_phone?: string | null
          category?: string | null
          channel_name?: string
          completed_at?: string | null
          created_at?: string
          estimated_wait_seconds?: number | null
          id?: string
          incident_id?: string | null
          notes?: string | null
          priority?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "call_queue_call_id_fkey"
            columns: ["call_id"]
            isOneToOne: false
            referencedRelation: "call_history"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_queue_incident_id_fkey"
            columns: ["incident_id"]
            isOneToOne: false
            referencedRelation: "incidents"
            referencedColumns: ["id"]
          },
        ]
      }
      call_recordings: {
        Row: {
          agora_resource_id: string | null
          agora_sid: string | null
          call_id: string
          channel_name: string | null
          created_at: string
          duration_seconds: number | null
          file_size_bytes: number | null
          file_type: string
          file_url: string
          id: string
          incident_id: string | null
          recorded_by: string | null
        }
        Insert: {
          agora_resource_id?: string | null
          agora_sid?: string | null
          call_id: string
          channel_name?: string | null
          created_at?: string
          duration_seconds?: number | null
          file_size_bytes?: number | null
          file_type?: string
          file_url: string
          id?: string
          incident_id?: string | null
          recorded_by?: string | null
        }
        Update: {
          agora_resource_id?: string | null
          agora_sid?: string | null
          call_id?: string
          channel_name?: string | null
          created_at?: string
          duration_seconds?: number | null
          file_size_bytes?: number | null
          file_type?: string
          file_url?: string
          id?: string
          incident_id?: string | null
          recorded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "call_recordings_call_id_fkey"
            columns: ["call_id"]
            isOneToOne: false
            referencedRelation: "call_history"
            referencedColumns: ["id"]
          },
        ]
      }
      call_rejections: {
        Row: {
          call_id: string
          id: string
          operator_id: string
          reason: string
          rejected_at: string
        }
        Insert: {
          call_id: string
          id?: string
          operator_id: string
          reason?: string
          rejected_at?: string
        }
        Update: {
          call_id?: string
          id?: string
          operator_id?: string
          reason?: string
          rejected_at?: string
        }
        Relationships: []
      }
      call_transcriptions: {
        Row: {
          call_id: string
          content: string
          created_at: string
          id: string
          incident_id: string | null
          is_final: boolean
          language: string | null
          operator_id: string | null
          operator_name: string | null
          speaker: string
          timestamp_ms: number
        }
        Insert: {
          call_id: string
          content: string
          created_at?: string
          id?: string
          incident_id?: string | null
          is_final?: boolean
          language?: string | null
          operator_id?: string | null
          operator_name?: string | null
          speaker?: string
          timestamp_ms?: number
        }
        Update: {
          call_id?: string
          content?: string
          created_at?: string
          id?: string
          incident_id?: string | null
          is_final?: boolean
          language?: string | null
          operator_id?: string | null
          operator_name?: string | null
          speaker?: string
          timestamp_ms?: number
        }
        Relationships: [
          {
            foreignKeyName: "call_transcriptions_incident_id_fkey"
            columns: ["incident_id"]
            isOneToOne: false
            referencedRelation: "incidents"
            referencedColumns: ["id"]
          },
        ]
      }
      call_transfers: {
        Row: {
          accepted_at: string | null
          call_id: string | null
          call_type: string
          channel_name: string | null
          context_data: Json | null
          created_at: string
          from_operator_id: string
          id: string
          incident_id: string | null
          rejected_at: string | null
          status: string
          to_operator_id: string
          transfer_notes: string | null
        }
        Insert: {
          accepted_at?: string | null
          call_id?: string | null
          call_type?: string
          channel_name?: string | null
          context_data?: Json | null
          created_at?: string
          from_operator_id: string
          id?: string
          incident_id?: string | null
          rejected_at?: string | null
          status?: string
          to_operator_id: string
          transfer_notes?: string | null
        }
        Update: {
          accepted_at?: string | null
          call_id?: string | null
          call_type?: string
          channel_name?: string | null
          context_data?: Json | null
          created_at?: string
          from_operator_id?: string
          id?: string
          incident_id?: string | null
          rejected_at?: string | null
          status?: string
          to_operator_id?: string
          transfer_notes?: string | null
        }
        Relationships: []
      }
      cell_towers_cache: {
        Row: {
          average_signal_strength: number | null
          cellid: number
          fetched_at: string
          id: string
          lac: number
          lat: number
          lng: number
          mcc: number
          mnc: number
          radio: string
          range: number | null
          samples: number | null
        }
        Insert: {
          average_signal_strength?: number | null
          cellid: number
          fetched_at?: string
          id?: string
          lac: number
          lat: number
          lng: number
          mcc: number
          mnc: number
          radio?: string
          range?: number | null
          samples?: number | null
        }
        Update: {
          average_signal_strength?: number | null
          cellid?: number
          fetched_at?: string
          id?: string
          lac?: number
          lat?: number
          lng?: number
          mcc?: number
          mnc?: number
          radio?: string
          range?: number | null
          samples?: number | null
        }
        Relationships: []
      }
      commune_bounds: {
        Row: {
          commune_name: string
          id: string
          max_lat: number
          max_lng: number
          min_lat: number
          min_lng: number
        }
        Insert: {
          commune_name: string
          id?: string
          max_lat: number
          max_lng: number
          min_lat: number
          min_lng: number
        }
        Update: {
          commune_name?: string
          id?: string
          max_lat?: number
          max_lng?: number
          min_lat?: number
          min_lng?: number
        }
        Relationships: []
      }
      commune_health_data: {
        Row: {
          commune_name: string
          created_at: string | null
          id: string
          nb_aires_sante: number
          nb_ess: number
          nb_villages_avenues: number
          population: number
          zone_sante_name: string
        }
        Insert: {
          commune_name: string
          created_at?: string | null
          id?: string
          nb_aires_sante?: number
          nb_ess?: number
          nb_villages_avenues?: number
          population?: number
          zone_sante_name: string
        }
        Update: {
          commune_name?: string
          created_at?: string | null
          id?: string
          nb_aires_sante?: number
          nb_ess?: number
          nb_villages_avenues?: number
          population?: number
          zone_sante_name?: string
        }
        Relationships: []
      }
      dhis2_data_element_mapping: {
        Row: {
          aggregation_type: string | null
          created_at: string | null
          dhis2_category_combo_uid: string | null
          dhis2_data_element_uid: string
          id: string
          is_active: boolean | null
          pabx_indicator_code: string
          pabx_indicator_label: string | null
          source_query: string | null
          source_table: string
        }
        Insert: {
          aggregation_type?: string | null
          created_at?: string | null
          dhis2_category_combo_uid?: string | null
          dhis2_data_element_uid: string
          id?: string
          is_active?: boolean | null
          pabx_indicator_code: string
          pabx_indicator_label?: string | null
          source_query?: string | null
          source_table: string
        }
        Update: {
          aggregation_type?: string | null
          created_at?: string | null
          dhis2_category_combo_uid?: string | null
          dhis2_data_element_uid?: string
          id?: string
          is_active?: boolean | null
          pabx_indicator_code?: string
          pabx_indicator_label?: string | null
          source_query?: string | null
          source_table?: string
        }
        Relationships: []
      }
      dhis2_export_log: {
        Row: {
          completed_at: string | null
          created_at: string | null
          error_message: string | null
          export_type: string | null
          exported_by: string | null
          id: string
          org_unit_name: string | null
          org_unit_uid: string | null
          period: string
          response_data: Json | null
          started_at: string | null
          status: string | null
          values_ignored: number | null
          values_imported: number | null
          values_sent: number | null
          values_updated: number | null
        }
        Insert: {
          completed_at?: string | null
          created_at?: string | null
          error_message?: string | null
          export_type?: string | null
          exported_by?: string | null
          id?: string
          org_unit_name?: string | null
          org_unit_uid?: string | null
          period: string
          response_data?: Json | null
          started_at?: string | null
          status?: string | null
          values_ignored?: number | null
          values_imported?: number | null
          values_sent?: number | null
          values_updated?: number | null
        }
        Update: {
          completed_at?: string | null
          created_at?: string | null
          error_message?: string | null
          export_type?: string | null
          exported_by?: string | null
          id?: string
          org_unit_name?: string | null
          org_unit_uid?: string | null
          period?: string
          response_data?: Json | null
          started_at?: string | null
          status?: string | null
          values_ignored?: number | null
          values_imported?: number | null
          values_sent?: number | null
          values_updated?: number | null
        }
        Relationships: []
      }
      dhis2_org_unit_mapping: {
        Row: {
          created_at: string | null
          dhis2_org_unit_name: string | null
          dhis2_org_unit_uid: string
          id: string
          level: number | null
          pabx_commune: string
          pabx_zone_sante: string | null
        }
        Insert: {
          created_at?: string | null
          dhis2_org_unit_name?: string | null
          dhis2_org_unit_uid: string
          id?: string
          level?: number | null
          pabx_commune: string
          pabx_zone_sante?: string | null
        }
        Update: {
          created_at?: string | null
          dhis2_org_unit_name?: string | null
          dhis2_org_unit_uid?: string
          id?: string
          level?: number | null
          pabx_commune?: string
          pabx_zone_sante?: string | null
        }
        Relationships: []
      }
      dispatch_timeline: {
        Row: {
          created_at: string
          created_by: string
          description: string | null
          dispatch_id: string
          event_type: string
          id: string
          incident_id: string | null
          lat: number | null
          lng: number | null
          metadata: Json | null
          title: string
        }
        Insert: {
          created_at?: string
          created_by: string
          description?: string | null
          dispatch_id: string
          event_type?: string
          id?: string
          incident_id?: string | null
          lat?: number | null
          lng?: number | null
          metadata?: Json | null
          title: string
        }
        Update: {
          created_at?: string
          created_by?: string
          description?: string | null
          dispatch_id?: string
          event_type?: string
          id?: string
          incident_id?: string | null
          lat?: number | null
          lng?: number | null
          metadata?: Json | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "dispatch_timeline_dispatch_id_fkey"
            columns: ["dispatch_id"]
            isOneToOne: false
            referencedRelation: "dispatches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispatch_timeline_incident_id_fkey"
            columns: ["incident_id"]
            isOneToOne: false
            referencedRelation: "incidents"
            referencedColumns: ["id"]
          },
        ]
      }
      dispatches: {
        Row: {
          admission_recorded_at: string | null
          admission_recorded_by: string | null
          arrived_at: string | null
          assigned_structure_address: string | null
          assigned_structure_id: string | null
          assigned_structure_lat: number | null
          assigned_structure_lng: number | null
          assigned_structure_name: string | null
          assigned_structure_phone: string | null
          assigned_structure_type: string | null
          completed_at: string | null
          created_at: string
          dispatched_at: string
          dispatched_by: string | null
          hospital_data: Json | null
          hospital_notes: string | null
          hospital_responded_at: string | null
          hospital_status: string | null
          id: string
          incident_id: string
          notes: string | null
          rescuer_id: string | null
          status: string
          unit_id: string
          updated_at: string
        }
        Insert: {
          admission_recorded_at?: string | null
          admission_recorded_by?: string | null
          arrived_at?: string | null
          assigned_structure_address?: string | null
          assigned_structure_id?: string | null
          assigned_structure_lat?: number | null
          assigned_structure_lng?: number | null
          assigned_structure_name?: string | null
          assigned_structure_phone?: string | null
          assigned_structure_type?: string | null
          completed_at?: string | null
          created_at?: string
          dispatched_at?: string
          dispatched_by?: string | null
          hospital_data?: Json | null
          hospital_notes?: string | null
          hospital_responded_at?: string | null
          hospital_status?: string | null
          id?: string
          incident_id: string
          notes?: string | null
          rescuer_id?: string | null
          status?: string
          unit_id: string
          updated_at?: string
        }
        Update: {
          admission_recorded_at?: string | null
          admission_recorded_by?: string | null
          arrived_at?: string | null
          assigned_structure_address?: string | null
          assigned_structure_id?: string | null
          assigned_structure_lat?: number | null
          assigned_structure_lng?: number | null
          assigned_structure_name?: string | null
          assigned_structure_phone?: string | null
          assigned_structure_type?: string | null
          completed_at?: string | null
          created_at?: string
          dispatched_at?: string
          dispatched_by?: string | null
          hospital_data?: Json | null
          hospital_notes?: string | null
          hospital_responded_at?: string | null
          hospital_status?: string | null
          id?: string
          incident_id?: string
          notes?: string | null
          rescuer_id?: string | null
          status?: string
          unit_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "dispatches_incident_id_fkey"
            columns: ["incident_id"]
            isOneToOne: false
            referencedRelation: "incidents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispatches_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
        ]
      }
      field_reports: {
        Row: {
          category: string
          created_at: string | null
          description: string
          dispatch_id: string | null
          id: string
          incident_id: string | null
          location_lat: number | null
          location_lng: number | null
          media_urls: string[] | null
          severity: string
          status: string | null
          unit_id: string | null
          updated_at: string | null
          user_id: string
        }
        Insert: {
          category: string
          created_at?: string | null
          description: string
          dispatch_id?: string | null
          id?: string
          incident_id?: string | null
          location_lat?: number | null
          location_lng?: number | null
          media_urls?: string[] | null
          severity?: string
          status?: string | null
          unit_id?: string | null
          updated_at?: string | null
          user_id: string
        }
        Update: {
          category?: string
          created_at?: string | null
          description?: string
          dispatch_id?: string | null
          id?: string
          incident_id?: string | null
          location_lat?: number | null
          location_lng?: number | null
          media_urls?: string[] | null
          severity?: string
          status?: string | null
          unit_id?: string | null
          updated_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "field_reports_dispatch_id_fkey"
            columns: ["dispatch_id"]
            isOneToOne: false
            referencedRelation: "dispatches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "field_reports_incident_id_fkey"
            columns: ["incident_id"]
            isOneToOne: false
            referencedRelation: "incidents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "field_reports_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
        ]
      }
      health_structures: {
        Row: {
          address: string
          available_beds: number | null
          capacity: number | null
          contact_person: string | null
          created_at: string | null
          email: string | null
          equipment: string[] | null
          id: string
          is_open: boolean | null
          lat: number | null
          linked_user_id: string | null
          lng: number | null
          name: string
          official_name: string | null
          operating_hours: string | null
          phone: string
          rating: number | null
          short_name: string | null
          specialties: string[] | null
          type: string
          updated_at: string | null
        }
        Insert: {
          address: string
          available_beds?: number | null
          capacity?: number | null
          contact_person?: string | null
          created_at?: string | null
          email?: string | null
          equipment?: string[] | null
          id?: string
          is_open?: boolean | null
          lat?: number | null
          linked_user_id?: string | null
          lng?: number | null
          name: string
          official_name?: string | null
          operating_hours?: string | null
          phone: string
          rating?: number | null
          short_name?: string | null
          specialties?: string[] | null
          type?: string
          updated_at?: string | null
        }
        Update: {
          address?: string
          available_beds?: number | null
          capacity?: number | null
          contact_person?: string | null
          created_at?: string | null
          email?: string | null
          equipment?: string[] | null
          id?: string
          is_open?: boolean | null
          lat?: number | null
          linked_user_id?: string | null
          lng?: number | null
          name?: string
          official_name?: string | null
          operating_hours?: string | null
          phone?: string
          rating?: number | null
          short_name?: string | null
          specialties?: string[] | null
          type?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      hospital_constraints: {
        Row: {
          constraint_type: string
          created_at: string
          description: string | null
          id: string
          is_resolved: boolean
          reported_by: string | null
          resolved_at: string | null
          resolved_by: string | null
          severity: string
          structure_id: string
          updated_at: string
        }
        Insert: {
          constraint_type?: string
          created_at?: string
          description?: string | null
          id?: string
          is_resolved?: boolean
          reported_by?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          severity?: string
          structure_id: string
          updated_at?: string
        }
        Update: {
          constraint_type?: string
          created_at?: string
          description?: string | null
          id?: string
          is_resolved?: boolean
          reported_by?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          severity?: string
          structure_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "hospital_constraints_structure_id_fkey"
            columns: ["structure_id"]
            isOneToOne: false
            referencedRelation: "health_structures"
            referencedColumns: ["id"]
          },
        ]
      }
      hospital_reports: {
        Row: {
          created_at: string
          dispatch_id: string
          id: string
          incident_id: string | null
          report_data: Json
          sent_at: string
          sent_by: string | null
          structure_id: string | null
          summary: string | null
        }
        Insert: {
          created_at?: string
          dispatch_id: string
          id?: string
          incident_id?: string | null
          report_data?: Json
          sent_at?: string
          sent_by?: string | null
          structure_id?: string | null
          summary?: string | null
        }
        Update: {
          created_at?: string
          dispatch_id?: string
          id?: string
          incident_id?: string | null
          report_data?: Json
          sent_at?: string
          sent_by?: string | null
          structure_id?: string | null
          summary?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "hospital_reports_dispatch_id_fkey"
            columns: ["dispatch_id"]
            isOneToOne: false
            referencedRelation: "dispatches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hospital_reports_incident_id_fkey"
            columns: ["incident_id"]
            isOneToOne: false
            referencedRelation: "incidents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hospital_reports_structure_id_fkey"
            columns: ["structure_id"]
            isOneToOne: false
            referencedRelation: "health_structures"
            referencedColumns: ["id"]
          },
        ]
      }
      incident_assessments: {
        Row: {
          assessed_at: string
          assessed_by: string
          breathing_status: string
          consciousness_level: string
          created_at: string
          dispatch_id: string
          evacuation_reason: string | null
          evacuation_required: boolean
          id: string
          incident_id: string | null
          initial_actions: string | null
          injuries_description: string | null
          notes: string | null
          pulse_status: string | null
          severity_score: number
          updated_at: string
          vital_signs: Json | null
        }
        Insert: {
          assessed_at?: string
          assessed_by: string
          breathing_status?: string
          consciousness_level?: string
          created_at?: string
          dispatch_id: string
          evacuation_reason?: string | null
          evacuation_required?: boolean
          id?: string
          incident_id?: string | null
          initial_actions?: string | null
          injuries_description?: string | null
          notes?: string | null
          pulse_status?: string | null
          severity_score?: number
          updated_at?: string
          vital_signs?: Json | null
        }
        Update: {
          assessed_at?: string
          assessed_by?: string
          breathing_status?: string
          consciousness_level?: string
          created_at?: string
          dispatch_id?: string
          evacuation_reason?: string | null
          evacuation_required?: boolean
          id?: string
          incident_id?: string | null
          initial_actions?: string | null
          injuries_description?: string | null
          notes?: string | null
          pulse_status?: string | null
          severity_score?: number
          updated_at?: string
          vital_signs?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "incident_assessments_dispatch_id_fkey"
            columns: ["dispatch_id"]
            isOneToOne: false
            referencedRelation: "dispatches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "incident_assessments_incident_id_fkey"
            columns: ["incident_id"]
            isOneToOne: false
            referencedRelation: "incidents"
            referencedColumns: ["id"]
          },
        ]
      }
      incidents: {
        Row: {
          archived_at: string | null
          assigned_operator_id: string | null
          battery_level: string | null
          caller_name: string | null
          caller_phone: string | null
          caller_realtime_lat: number | null
          caller_realtime_lng: number | null
          caller_realtime_updated_at: string | null
          citizen_id: string | null
          commune: string | null
          created_at: string
          description: string | null
          device_model: string | null
          ended_by: string | null
          id: string
          incident_at: string | null
          location_address: string | null
          location_lat: number | null
          location_lng: number | null
          media_type: string | null
          media_urls: string[] | null
          network_state: string | null
          notes: string | null
          priority: Database["public"]["Enums"]["incident_priority"]
          province: string | null
          recommended_actions: string | null
          recommended_facility: string | null
          reference: string
          resolved_at: string | null
          status: Database["public"]["Enums"]["incident_status"]
          title: string
          type: string
          updated_at: string
          ville: string | null
        }
        Insert: {
          archived_at?: string | null
          assigned_operator_id?: string | null
          battery_level?: string | null
          caller_name?: string | null
          caller_phone?: string | null
          caller_realtime_lat?: number | null
          caller_realtime_lng?: number | null
          caller_realtime_updated_at?: string | null
          citizen_id?: string | null
          commune?: string | null
          created_at?: string
          description?: string | null
          device_model?: string | null
          ended_by?: string | null
          id?: string
          incident_at?: string | null
          location_address?: string | null
          location_lat?: number | null
          location_lng?: number | null
          media_type?: string | null
          media_urls?: string[] | null
          network_state?: string | null
          notes?: string | null
          priority?: Database["public"]["Enums"]["incident_priority"]
          province?: string | null
          recommended_actions?: string | null
          recommended_facility?: string | null
          reference: string
          resolved_at?: string | null
          status?: Database["public"]["Enums"]["incident_status"]
          title: string
          type: string
          updated_at?: string
          ville?: string | null
        }
        Update: {
          archived_at?: string | null
          assigned_operator_id?: string | null
          battery_level?: string | null
          caller_name?: string | null
          caller_phone?: string | null
          caller_realtime_lat?: number | null
          caller_realtime_lng?: number | null
          caller_realtime_updated_at?: string | null
          citizen_id?: string | null
          commune?: string | null
          created_at?: string
          description?: string | null
          device_model?: string | null
          ended_by?: string | null
          id?: string
          incident_at?: string | null
          location_address?: string | null
          location_lat?: number | null
          location_lng?: number | null
          media_type?: string | null
          media_urls?: string[] | null
          network_state?: string | null
          notes?: string | null
          priority?: Database["public"]["Enums"]["incident_priority"]
          province?: string | null
          recommended_actions?: string | null
          recommended_facility?: string | null
          reference?: string
          resolved_at?: string | null
          status?: Database["public"]["Enums"]["incident_status"]
          title?: string
          type?: string
          updated_at?: string
          ville?: string | null
        }
        Relationships: []
      }
      messages: {
        Row: {
          audio_duration: number | null
          audio_url: string | null
          content: string
          created_at: string
          id: string
          intervention_id: string | null
          read_at: string | null
          recipient_id: string
          recipient_type: string
          sender_id: string
          type: string
        }
        Insert: {
          audio_duration?: number | null
          audio_url?: string | null
          content: string
          created_at?: string
          id?: string
          intervention_id?: string | null
          read_at?: string | null
          recipient_id: string
          recipient_type?: string
          sender_id: string
          type?: string
        }
        Update: {
          audio_duration?: number | null
          audio_url?: string | null
          content?: string
          created_at?: string
          id?: string
          intervention_id?: string | null
          read_at?: string | null
          recipient_id?: string
          recipient_type?: string
          sender_id?: string
          type?: string
        }
        Relationships: []
      }
      notifications: {
        Row: {
          body: string | null
          created_at: string
          id: string
          is_read: boolean
          message: string
          reference_id: string | null
          title: string
          type: string
          user_id: string
        }
        Insert: {
          body?: string | null
          created_at?: string
          id?: string
          is_read?: boolean
          message: string
          reference_id?: string | null
          title: string
          type?: string
          user_id: string
        }
        Update: {
          body?: string | null
          created_at?: string
          id?: string
          is_read?: boolean
          message?: string
          reference_id?: string | null
          title?: string
          type?: string
          user_id?: string
        }
        Relationships: []
      }
      opencellid_quota: {
        Row: {
          id: string
          request_count: number
          request_date: string
          updated_at: string | null
        }
        Insert: {
          id?: string
          request_count?: number
          request_date?: string
          updated_at?: string | null
        }
        Update: {
          id?: string
          request_count?: number
          request_date?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      operational_zones: {
        Row: {
          color: string | null
          communes: string[]
          created_at: string | null
          description: string | null
          id: string
          is_active: boolean | null
          name: string
          updated_at: string | null
        }
        Insert: {
          color?: string | null
          communes?: string[]
          created_at?: string | null
          description?: string | null
          id?: string
          is_active?: boolean | null
          name: string
          updated_at?: string | null
        }
        Update: {
          color?: string | null
          communes?: string[]
          created_at?: string | null
          description?: string | null
          id?: string
          is_active?: boolean | null
          name?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      operator_calls: {
        Row: {
          answered_at: string | null
          call_type: string
          callee_profile_id: string
          caller_name: string | null
          caller_profile_id: string
          channel_name: string
          created_at: string
          ended_at: string | null
          id: string
          started_at: string
          status: string
        }
        Insert: {
          answered_at?: string | null
          call_type?: string
          callee_profile_id: string
          caller_name?: string | null
          caller_profile_id: string
          channel_name: string
          created_at?: string
          ended_at?: string | null
          id?: string
          started_at?: string
          status?: string
        }
        Update: {
          answered_at?: string | null
          call_type?: string
          callee_profile_id?: string
          caller_name?: string | null
          caller_profile_id?: string
          channel_name?: string
          created_at?: string
          ended_at?: string | null
          id?: string
          started_at?: string
          status?: string
        }
        Relationships: []
      }
      rate_limits: {
        Row: {
          count: number
          created_at: string
          expires_at: string
          id: string
          key: string
          window_start: string
          window_type: string
        }
        Insert: {
          count?: number
          created_at?: string
          expires_at?: string
          id?: string
          key: string
          window_start?: string
          window_type?: string
        }
        Update: {
          count?: number
          created_at?: string
          expires_at?: string
          id?: string
          key?: string
          window_start?: string
          window_type?: string
        }
        Relationships: []
      }
      signalement_media: {
        Row: {
          created_at: string | null
          duration: number | null
          filename: string
          id: string
          signalement_id: string
          thumbnail: string | null
          type: string
          url: string
        }
        Insert: {
          created_at?: string | null
          duration?: number | null
          filename: string
          id?: string
          signalement_id: string
          thumbnail?: string | null
          type?: string
          url: string
        }
        Update: {
          created_at?: string | null
          duration?: number | null
          filename?: string
          id?: string
          signalement_id?: string
          thumbnail?: string | null
          type?: string
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "signalement_media_signalement_id_fkey"
            columns: ["signalement_id"]
            isOneToOne: false
            referencedRelation: "signalements"
            referencedColumns: ["id"]
          },
        ]
      }
      signalement_notes: {
        Row: {
          author: string
          created_at: string | null
          id: string
          signalement_id: string
          text: string
        }
        Insert: {
          author: string
          created_at?: string | null
          id?: string
          signalement_id: string
          text: string
        }
        Update: {
          author?: string
          created_at?: string | null
          id?: string
          signalement_id?: string
          text?: string
        }
        Relationships: [
          {
            foreignKeyName: "signalement_notes_signalement_id_fkey"
            columns: ["signalement_id"]
            isOneToOne: false
            referencedRelation: "signalements"
            referencedColumns: ["id"]
          },
        ]
      }
      signalements: {
        Row: {
          assigned_to: string | null
          category: string
          citizen_name: string | null
          citizen_phone: string | null
          commune: string | null
          created_at: string | null
          description: string | null
          id: string
          is_anonymous: boolean | null
          lat: number | null
          lng: number | null
          priority: string
          province: string
          reference: string
          status: string
          structure_id: string | null
          structure_name: string | null
          submitted_by_auth_user_id: string | null
          title: string
          updated_at: string | null
          ville: string
        }
        Insert: {
          assigned_to?: string | null
          category: string
          citizen_name?: string | null
          citizen_phone?: string | null
          commune?: string | null
          created_at?: string | null
          description?: string | null
          id?: string
          is_anonymous?: boolean | null
          lat?: number | null
          lng?: number | null
          priority?: string
          province?: string
          reference: string
          status?: string
          structure_id?: string | null
          structure_name?: string | null
          submitted_by_auth_user_id?: string | null
          title: string
          updated_at?: string | null
          ville?: string
        }
        Update: {
          assigned_to?: string | null
          category?: string
          citizen_name?: string | null
          citizen_phone?: string | null
          commune?: string | null
          created_at?: string | null
          description?: string | null
          id?: string
          is_anonymous?: boolean | null
          lat?: number | null
          lng?: number | null
          priority?: string
          province?: string
          reference?: string
          status?: string
          structure_id?: string | null
          structure_name?: string | null
          submitted_by_auth_user_id?: string | null
          title?: string
          updated_at?: string | null
          ville?: string
        }
        Relationships: [
          {
            foreignKeyName: "signalements_structure_id_fkey"
            columns: ["structure_id"]
            isOneToOne: false
            referencedRelation: "health_structures"
            referencedColumns: ["id"]
          },
        ]
      }
      sip_config: {
        Row: {
          display_name: string
          enabled: boolean
          id: string
          sip_domain: string
          updated_at: string
          updated_by: string | null
          wss_url: string
        }
        Insert: {
          display_name?: string
          enabled?: boolean
          id?: string
          sip_domain?: string
          updated_at?: string
          updated_by?: string | null
          wss_url?: string
        }
        Update: {
          display_name?: string
          enabled?: boolean
          id?: string
          sip_domain?: string
          updated_at?: string
          updated_by?: string | null
          wss_url?: string
        }
        Relationships: []
      }
      sos_questions: {
        Row: {
          category: string
          created_at: string
          display_order: number
          id: string
          is_active: boolean
          is_required: boolean
          options: Json | null
          parent_question_key: string | null
          question_key: string
          question_text: string
          question_type: string
          show_if_answer: Json | null
          template: string
          translations: Json | null
          updated_at: string
        }
        Insert: {
          category?: string
          created_at?: string
          display_order?: number
          id?: string
          is_active?: boolean
          is_required?: boolean
          options?: Json | null
          parent_question_key?: string | null
          question_key: string
          question_text: string
          question_type?: string
          show_if_answer?: Json | null
          template?: string
          translations?: Json | null
          updated_at?: string
        }
        Update: {
          category?: string
          created_at?: string
          display_order?: number
          id?: string
          is_active?: boolean
          is_required?: boolean
          options?: Json | null
          parent_question_key?: string | null
          question_key?: string
          question_text?: string
          question_type?: string
          show_if_answer?: Json | null
          template?: string
          translations?: Json | null
          updated_at?: string
        }
        Relationships: []
      }
      sos_questions_audit: {
        Row: {
          action: string
          changed_at: string
          changed_by: string | null
          id: string
          new_value: Json | null
          old_value: Json | null
          question_id: string
        }
        Insert: {
          action?: string
          changed_at?: string
          changed_by?: string | null
          id?: string
          new_value?: Json | null
          old_value?: Json | null
          question_id: string
        }
        Update: {
          action?: string
          changed_at?: string
          changed_by?: string | null
          id?: string
          new_value?: Json | null
          old_value?: Json | null
          question_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sos_questions_audit_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "sos_questions"
            referencedColumns: ["id"]
          },
        ]
      }
      sos_responses: {
        Row: {
          answer: string | null
          answered_at: string | null
          answers: Json | null
          call_id: string | null
          citizen_id: string | null
          created_at: string
          gravity_level: string | null
          gravity_score: number | null
          id: string
          incident_id: string
          question_key: string
          question_text: string
        }
        Insert: {
          answer?: string | null
          answered_at?: string | null
          answers?: Json | null
          call_id?: string | null
          citizen_id?: string | null
          created_at?: string
          gravity_level?: string | null
          gravity_score?: number | null
          id?: string
          incident_id: string
          question_key: string
          question_text: string
        }
        Update: {
          answer?: string | null
          answered_at?: string | null
          answers?: Json | null
          call_id?: string | null
          citizen_id?: string | null
          created_at?: string
          gravity_level?: string | null
          gravity_score?: number | null
          id?: string
          incident_id?: string
          question_key?: string
          question_text?: string
        }
        Relationships: [
          {
            foreignKeyName: "sos_responses_call_id_fkey"
            columns: ["call_id"]
            isOneToOne: false
            referencedRelation: "call_history"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sos_responses_incident_id_fkey"
            columns: ["incident_id"]
            isOneToOne: false
            referencedRelation: "incidents"
            referencedColumns: ["id"]
          },
        ]
      }
      units: {
        Row: {
          agent_name: string | null
          app_version: string | null
          battery: number | null
          callsign: string
          created_at: string
          heading: number | null
          id: string
          last_location_update: string | null
          location_lat: number | null
          location_lng: number | null
          network: string | null
          personnel: string[] | null
          status: Database["public"]["Enums"]["unit_status"]
          tablet_id: string | null
          type: string
          updated_at: string
          vehicle_plate: string | null
          vehicle_type: string | null
          zone_id: string | null
        }
        Insert: {
          agent_name?: string | null
          app_version?: string | null
          battery?: number | null
          callsign: string
          created_at?: string
          heading?: number | null
          id?: string
          last_location_update?: string | null
          location_lat?: number | null
          location_lng?: number | null
          network?: string | null
          personnel?: string[] | null
          status?: Database["public"]["Enums"]["unit_status"]
          tablet_id?: string | null
          type: string
          updated_at?: string
          vehicle_plate?: string | null
          vehicle_type?: string | null
          zone_id?: string | null
        }
        Update: {
          agent_name?: string | null
          app_version?: string | null
          battery?: number | null
          callsign?: string
          created_at?: string
          heading?: number | null
          id?: string
          last_location_update?: string | null
          location_lat?: number | null
          location_lng?: number | null
          network?: string | null
          personnel?: string[] | null
          status?: Database["public"]["Enums"]["unit_status"]
          tablet_id?: string | null
          type?: string
          updated_at?: string
          vehicle_plate?: string | null
          vehicle_type?: string | null
          zone_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "units_zone_id_fkey"
            columns: ["zone_id"]
            isOneToOne: false
            referencedRelation: "operational_zones"
            referencedColumns: ["id"]
          },
        ]
      }
      users_directory: {
        Row: {
          active_call_id: string | null
          address: string | null
          agent_login_id: string | null
          allergies: string[] | null
          assigned_unit_id: string | null
          auth_user_id: string | null
          available: boolean | null
          blood_type: string | null
          call_count: number | null
          created_at: string | null
          credentials_sent: boolean | null
          date_of_birth: string | null
          email: string | null
          emergency_contact_name: string | null
          emergency_contact_phone: string | null
          fcm_token: string | null
          first_name: string
          grade: string | null
          id: string
          id_number: string | null
          is_on_call: boolean | null
          language: string | null
          last_call_at: string | null
          last_name: string
          last_seen_at: string | null
          matricule: string | null
          medical_history: string[] | null
          medications: string[] | null
          must_change_password: boolean | null
          notes: string | null
          phone: string | null
          photo_url: string | null
          pin_code: string | null
          role: Database["public"]["Enums"]["user_role"]
          specialization: string | null
          specialties: string[] | null
          status: string | null
          type: string | null
          updated_at: string | null
          vehicle_id: string | null
          zone: string | null
        }
        Insert: {
          active_call_id?: string | null
          address?: string | null
          agent_login_id?: string | null
          allergies?: string[] | null
          assigned_unit_id?: string | null
          auth_user_id?: string | null
          available?: boolean | null
          blood_type?: string | null
          call_count?: number | null
          created_at?: string | null
          credentials_sent?: boolean | null
          date_of_birth?: string | null
          email?: string | null
          emergency_contact_name?: string | null
          emergency_contact_phone?: string | null
          fcm_token?: string | null
          first_name: string
          grade?: string | null
          id?: string
          id_number?: string | null
          is_on_call?: boolean | null
          language?: string | null
          last_call_at?: string | null
          last_name: string
          last_seen_at?: string | null
          matricule?: string | null
          medical_history?: string[] | null
          medications?: string[] | null
          must_change_password?: boolean | null
          notes?: string | null
          phone?: string | null
          photo_url?: string | null
          pin_code?: string | null
          role?: Database["public"]["Enums"]["user_role"]
          specialization?: string | null
          specialties?: string[] | null
          status?: string | null
          type?: string | null
          updated_at?: string | null
          vehicle_id?: string | null
          zone?: string | null
        }
        Update: {
          active_call_id?: string | null
          address?: string | null
          agent_login_id?: string | null
          allergies?: string[] | null
          assigned_unit_id?: string | null
          auth_user_id?: string | null
          available?: boolean | null
          blood_type?: string | null
          call_count?: number | null
          created_at?: string | null
          credentials_sent?: boolean | null
          date_of_birth?: string | null
          email?: string | null
          emergency_contact_name?: string | null
          emergency_contact_phone?: string | null
          fcm_token?: string | null
          first_name?: string
          grade?: string | null
          id?: string
          id_number?: string | null
          is_on_call?: boolean | null
          language?: string | null
          last_call_at?: string | null
          last_name?: string
          last_seen_at?: string | null
          matricule?: string | null
          medical_history?: string[] | null
          medications?: string[] | null
          must_change_password?: boolean | null
          notes?: string | null
          phone?: string | null
          photo_url?: string | null
          pin_code?: string | null
          role?: Database["public"]["Enums"]["user_role"]
          specialization?: string | null
          specialties?: string[] | null
          status?: string | null
          type?: string | null
          updated_at?: string | null
          vehicle_id?: string | null
          zone?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "users_directory_assigned_unit_id_fkey"
            columns: ["assigned_unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
        ]
      }
      zone_units: {
        Row: {
          assigned_at: string | null
          id: string
          unit_id: string
          zone_id: string
        }
        Insert: {
          assigned_at?: string | null
          id?: string
          unit_id: string
          zone_id: string
        }
        Update: {
          assigned_at?: string | null
          id?: string
          unit_id?: string
          zone_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "zone_units_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "zone_units_zone_id_fkey"
            columns: ["zone_id"]
            isOneToOne: false
            referencedRelation: "operational_zones"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      mv_calls_by_commune: {
        Row: {
          avg_duration_seconds: number | null
          call_type: string | null
          commune: string | null
          status: string | null
          total: number | null
        }
        Relationships: []
      }
      mv_daily_kpis: {
        Row: {
          avg_resolution_seconds: number | null
          critical_count: number | null
          day: string | null
          high_count: number | null
          resolved_count: number | null
          total_incidents: number | null
        }
        Relationships: []
      }
      mv_incidents_by_commune: {
        Row: {
          commune: string | null
          first_at: string | null
          last_at: string | null
          priority: string | null
          status: string | null
          total: number | null
          type: string | null
        }
        Relationships: []
      }
      mv_signalements_by_commune: {
        Row: {
          category: string | null
          commune: string | null
          first_at: string | null
          last_at: string | null
          priority: string | null
          status: string | null
          total: number | null
        }
        Relationships: []
      }
    }
    Functions: {
      auto_assign_queue: { Args: never; Returns: undefined }
      claim_incoming_call: { Args: { p_channel_name: string }; Returns: Json }
      cleanup_expired_rate_limits: { Args: never; Returns: undefined }
      cleanup_stale_operators: { Args: never; Returns: undefined }
      cleanup_stale_queue_entries: { Args: never; Returns: undefined }
      create_signalement: {
        Args: {
          p_category: string
          p_citizen_name?: string
          p_citizen_phone?: string
          p_commune?: string
          p_description?: string
          p_is_anonymous?: boolean
          p_lat?: number
          p_lng?: number
          p_priority?: string
          p_province?: string
          p_reference: string
          p_structure_id?: string
          p_structure_name?: string
          p_title: string
          p_ville?: string
        }
        Returns: Json
      }
      get_user_role: { Args: { p_auth_user_id: string }; Returns: string }
      is_citizen_blocked: { Args: { p_citizen_id: string }; Returns: Json }
      is_linked_structure: {
        Args: { p_structure_id: string; p_user_id: string }
        Returns: boolean
      }
      refresh_api_materialized_views: { Args: never; Returns: undefined }
    }
    Enums: {
      call_status: "ringing" | "active" | "completed" | "missed" | "failed"
      call_type:
        | "incoming"
        | "outgoing"
        | "internal"
        | "audio"
        | "video"
        | "pbx"
      incident_priority: "critical" | "high" | "medium" | "low"
      incident_status:
        | "new"
        | "dispatched"
        | "in_progress"
        | "resolved"
        | "archived"
        | "pending"
        | "en_route"
        | "arrived"
        | "investigating"
        | "ended"
        | "en_route_hospital"
        | "arrived_hospital"
        | "declasse"
      unit_status:
        | "available"
        | "dispatched"
        | "en_route"
        | "on_scene"
        | "returning"
        | "offline"
      user_role:
        | "citoyen"
        | "secouriste"
        | "call_center"
        | "hopital"
        | "volontaire"
        | "superviseur"
        | "admin"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      call_status: ["ringing", "active", "completed", "missed", "failed"],
      call_type: ["incoming", "outgoing", "internal", "audio", "video", "pbx"],
      incident_priority: ["critical", "high", "medium", "low"],
      incident_status: [
        "new",
        "dispatched",
        "in_progress",
        "resolved",
        "archived",
        "pending",
        "en_route",
        "arrived",
        "investigating",
        "ended",
        "en_route_hospital",
        "arrived_hospital",
        "declasse",
      ],
      unit_status: [
        "available",
        "dispatched",
        "en_route",
        "on_scene",
        "returning",
        "offline",
      ],
      user_role: [
        "citoyen",
        "secouriste",
        "call_center",
        "hopital",
        "volontaire",
        "superviseur",
        "admin",
      ],
    },
  },
} as const
