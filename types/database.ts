export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      hotels: {
        Row: {
          id: string;
          name: string;
          country: string | null;
          timezone: string;
          currency: string;
          legal_name: string | null;
          legal_address: string | null;
          tax_id: string | null;
          iban: string | null;
          bic: string | null;
          invoice_footer: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          country?: string | null;
          timezone: string;
          currency?: string;
          legal_name?: string | null;
          legal_address?: string | null;
          tax_id?: string | null;
          iban?: string | null;
          bic?: string | null;
          invoice_footer?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          country?: string | null;
          timezone?: string;
          currency?: string;
          legal_name?: string | null;
          legal_address?: string | null;
          tax_id?: string | null;
          iban?: string | null;
          bic?: string | null;
          invoice_footer?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      hotel_members: {
        Row: {
          id: string;
          hotel_id: string;
          user_id: string;
          role: "owner" | "staff";
          created_at: string;
        };
        Insert: {
          id?: string;
          hotel_id: string;
          user_id: string;
          role?: "owner" | "staff";
          created_at?: string;
        };
        Update: {
          id?: string;
          hotel_id?: string;
          user_id?: string;
          role?: "owner" | "staff";
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "hotel_members_hotel_id_fkey";
            columns: ["hotel_id"];
            isOneToOne: false;
            referencedRelation: "hotels";
            referencedColumns: ["id"];
          }
        ];
      };
    };
    Views: Record<string, never>;
    Functions: {
      create_hotel_with_owner: {
        Args: {
          hotel_name: string;
          hotel_country?: string | null;
          hotel_timezone?: string | null;
          hotel_currency?: string | null;
          hotel_legal_name?: string | null;
          hotel_legal_address?: string | null;
          hotel_tax_id?: string | null;
          hotel_iban?: string | null;
          hotel_bic?: string | null;
          hotel_invoice_footer?: string | null;
        };
        Returns: string;
      };
      is_hotel_member: {
        Args: { target_hotel_id: string };
        Returns: boolean;
      };
      hotel_has_no_members: {
        Args: { target_hotel_id: string };
        Returns: boolean;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
