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
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      accounts: {
        Row: {
          created_at: string
          email: string | null
          provider: string
          updated_at: string
          user_id: string
          username: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email?: string | null
          provider?: string
          updated_at?: string
          user_id: string
          username: string
        }
        Update: {
          created_at?: string
          email?: string | null
          provider?: string
          updated_at?: string
          user_id?: string
          username?: string
        }
        Relationships: []
      }
      list_items: {
        Row: {
          created_at: string
          data: NonNullable<Json>
          doc_id: string
          list: string
          profile_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          data?: NonNullable<Json>
          doc_id: string
          list: string
          profile_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          data?: NonNullable<Json>
          doc_id?: string
          list?: string
          profile_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      simkl_connections: {
        Row: {
          access_token_encrypted: string
          access_token_expires_at: string | null
          import_watch_history: boolean
          last_activities: Json | null
          needs_reconnect: boolean
          refresh_token_encrypted: string | null
          scrobble_plays: boolean
          sync_cache: Json | null
          sync_watchlist: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          access_token_encrypted: string
          access_token_expires_at?: string | null
          import_watch_history?: boolean
          last_activities?: Json | null
          needs_reconnect?: boolean
          refresh_token_encrypted?: string | null
          scrobble_plays?: boolean
          sync_cache?: Json | null
          sync_watchlist?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          access_token_encrypted?: string
          access_token_expires_at?: string | null
          import_watch_history?: boolean
          last_activities?: Json | null
          needs_reconnect?: boolean
          refresh_token_encrypted?: string | null
          scrobble_plays?: boolean
          sync_cache?: Json | null
          sync_watchlist?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      simkl_pin_codes: {
        Row: {
          device_code_encrypted: string | null
          expires_at: string
          interval_seconds: number
          last_polled_at: string | null
          updated_at: string
          user_code_hash: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          device_code_encrypted?: string | null
          expires_at: string
          interval_seconds: number
          last_polled_at?: string | null
          updated_at?: string
          user_code_hash: string
          user_id: string
        }
        Update: {
          device_code_encrypted?: string | null
          expires_at?: string
          interval_seconds?: number
          last_polled_at?: string | null
          updated_at?: string
          user_code_hash?: string
          user_id?: string
        }
        Relationships: []
      }
      title_states: {
        Row: {
          created_at: string
          data: NonNullable<Json>
          doc_id: string
          profile_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          data?: NonNullable<Json>
          doc_id: string
          profile_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          data?: NonNullable<Json>
          doc_id?: string
          profile_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      trakt_connections: {
        Row: {
          access_token_encrypted: string
          expires_at: string
          import_watch_history: boolean
          last_activities: Json | null
          needs_reconnect: boolean
          refresh_token_encrypted: string
          scrobble_plays: boolean
          sync_cache: Json | null
          sync_watchlist: boolean
          updated_at: string
          user_id: string
          username: string | null
        }
        ComputedFields: never
        Insert: {
          access_token_encrypted: string
          expires_at: string
          import_watch_history?: boolean
          last_activities?: Json | null
          needs_reconnect?: boolean
          refresh_token_encrypted: string
          scrobble_plays?: boolean
          sync_cache?: Json | null
          sync_watchlist?: boolean
          updated_at?: string
          user_id: string
          username?: string | null
        }
        Update: {
          access_token_encrypted?: string
          expires_at?: string
          import_watch_history?: boolean
          last_activities?: Json | null
          needs_reconnect?: boolean
          refresh_token_encrypted?: string
          scrobble_plays?: boolean
          sync_cache?: Json | null
          sync_watchlist?: boolean
          updated_at?: string
          user_id?: string
          username?: string | null
        }
        Relationships: []
      }
      trakt_oauth_states: {
        Row: {
          expires_at: string
          state_hash: string
          updated_at: string
          user_id: string
          verifier_encrypted: string
        }
        ComputedFields: never
        Insert: {
          expires_at: string
          state_hash: string
          updated_at?: string
          user_id: string
          verifier_encrypted: string
        }
        Update: {
          expires_at?: string
          state_hash?: string
          updated_at?: string
          user_id?: string
          verifier_encrypted?: string
        }
        Relationships: []
      }
      watch_profiles: {
        Row: {
          avatar: string
          created_at: string
          created_at_ms: number
          has_pin: boolean
          id: string
          kids: boolean
          name: string
          pin_hash: string | null
          pin_salt: string | null
          updated_at: string
          updated_at_ms: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          avatar?: string
          created_at?: string
          created_at_ms?: number
          has_pin?: boolean
          id: string
          kids?: boolean
          name: string
          pin_hash?: string | null
          pin_salt?: string | null
          updated_at?: string
          updated_at_ms?: number
          user_id: string
        }
        Update: {
          avatar?: string
          created_at?: string
          created_at_ms?: number
          has_pin?: boolean
          id?: string
          kids?: boolean
          name?: string
          pin_hash?: string | null
          pin_salt?: string | null
          updated_at?: string
          updated_at_ms?: number
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      import_watchwave_data: {
        Args: {
          p_list_items: Json
          p_mode: string
          p_profiles: Json
          p_title_states: Json
        }
        Returns: undefined
      }
      set_profile_pin: {
        Args: { p_pin: string; p_profile_id: string; p_user_id: string }
        Returns: undefined
      }
      username_available: { Args: { candidate: string }; Returns: boolean }
      verify_profile_pin: {
        Args: { p_pin: string; p_profile_id: string; p_user_id: string }
        Returns: boolean
      }
    }
    Enums: {
      [_ in never]: never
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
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
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
