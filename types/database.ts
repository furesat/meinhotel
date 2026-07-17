export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      hotels: {
        Row: {
          id: string;
          name: string;
          country: string | null;
          address_street: string | null;
          address_zip: string | null;
          address_city: string | null;
          contact_phone: string | null;
          contact_email: string | null;
          website: string | null;
          timezone: string;
          currency: string;
          checkin_time: string;
          checkout_time: string;
          default_language: "de" | "tr";
          legal_name: string | null;
          legal_address: string | null;
          tax_id: string | null;
          commercial_register: string | null;
          city_tax_cents: number;
          settings: Json;
          iban: string | null;
          bic: string | null;
          invoice_footer: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: {
          id?: string;
          name?: string;
          country?: string | null;
          address_street?: string | null;
          address_zip?: string | null;
          address_city?: string | null;
          contact_phone?: string | null;
          contact_email?: string | null;
          website?: string | null;
          timezone?: string;
          currency?: string;
          checkin_time?: string;
          checkout_time?: string;
          default_language?: "de" | "tr";
          legal_name?: string | null;
          legal_address?: string | null;
          tax_id?: string | null;
          commercial_register?: string | null;
          city_tax_cents?: number;
          settings?: Json;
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
        Insert: never;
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
      room_categories: {
        Row: {
          id: string;
          hotel_id: string;
          name: string;
          code: string | null;
          max_occupancy: number;
          base_price_cents: number | null;
          description: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          hotel_id: string;
          name: string;
          code?: string | null;
          max_occupancy?: number;
          base_price_cents?: number | null;
          description?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          hotel_id?: string;
          name?: string;
          code?: string | null;
          max_occupancy?: number;
          base_price_cents?: number | null;
          description?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "room_categories_hotel_id_fkey";
            columns: ["hotel_id"];
            isOneToOne: false;
            referencedRelation: "hotels";
            referencedColumns: ["id"];
          }
        ];
      };
      rooms: {
        Row: {
          id: string;
          hotel_id: string;
          category_id: string;
          number: string;
          floor: string | null;
          housekeeping_status: "clean" | "dirty" | "inspected" | "out_of_order";
          is_active: boolean;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          hotel_id: string;
          category_id: string;
          number: string;
          floor?: string | null;
          housekeeping_status?: "clean" | "dirty" | "inspected" | "out_of_order";
          is_active?: boolean;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          hotel_id?: string;
          category_id?: string;
          number?: string;
          floor?: string | null;
          housekeeping_status?: "clean" | "dirty" | "inspected" | "out_of_order";
          is_active?: boolean;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "rooms_hotel_id_fkey";
            columns: ["hotel_id"];
            isOneToOne: false;
            referencedRelation: "hotels";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "rooms_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "room_categories";
            referencedColumns: ["id"];
          }
        ];
      };

      tax_rates: {
        Row: { id: string; hotel_id: string; name: string; rate_percent: number; kind: "accommodation" | "food" | "other" | "city_tax"; is_active: boolean; created_at: string; updated_at: string; };
        Insert: { id?: string; hotel_id: string; name: string; rate_percent: number; kind: "accommodation" | "food" | "other" | "city_tax"; is_active?: boolean; created_at?: string; updated_at?: string; };
        Update: { id?: string; hotel_id?: string; name?: string; rate_percent?: number; kind?: "accommodation" | "food" | "other" | "city_tax"; is_active?: boolean; created_at?: string; updated_at?: string; };
        Relationships: [{ foreignKeyName: "tax_rates_hotel_id_fkey"; columns: ["hotel_id"]; isOneToOne: false; referencedRelation: "hotels"; referencedColumns: ["id"]; }];
      };
      products: {
        Row: { id: string; hotel_id: string; code: string | null; name: string; category: string | null; kind: "accommodation" | "food" | "extra" | "city_tax"; unit_price_gross_cents: number; is_active: boolean; sort_order: number; created_at: string; updated_at: string; };
        Insert: { id?: string; hotel_id: string; code?: string | null; name: string; category?: string | null; kind?: "accommodation" | "food" | "extra" | "city_tax"; unit_price_gross_cents?: number; is_active?: boolean; sort_order?: number; created_at?: string; updated_at?: string; };
        Update: { id?: string; hotel_id?: string; code?: string | null; name?: string; category?: string | null; kind?: "accommodation" | "food" | "extra" | "city_tax"; unit_price_gross_cents?: number; is_active?: boolean; sort_order?: number; created_at?: string; updated_at?: string; };
        Relationships: [{ foreignKeyName: "products_hotel_id_fkey"; columns: ["hotel_id"]; isOneToOne: false; referencedRelation: "hotels"; referencedColumns: ["id"]; }];
      };
      guests: {
        Row: {
          id: string;
          hotel_id: string;
          first_name: string | null;
          last_name: string;
          gender: string | null;
          language: string | null;
          vip: boolean;
          blacklist: boolean;
          marketing_consent: boolean;
          secondary_phone: string | null;
          document_type: string | null;
          document_number: string | null;
          document_issued_by: string | null;
          document_expiry_date: string | null;
          place_of_birth: string | null;
          company_name: string | null;
          tax_id: string | null;
          billing_address: string | null;
          room_preference: string | null;
          bed_preference: string | null;
          smoking_preference: string | null;
          allergy_notes: string | null;
          special_requests: string | null;
          internal_warning: string | null;
          email: string | null;
          phone: string | null;
          address_line: string | null;
          city: string | null;
          zip: string | null;
          country: string | null;
          date_of_birth: string | null;
          nationality: string | null;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          hotel_id: string;
          first_name?: string | null;
          last_name: string;
          gender?: string | null;
          language?: string | null;
          vip?: boolean;
          blacklist?: boolean;
          marketing_consent?: boolean;
          secondary_phone?: string | null;
          document_type?: string | null;
          document_number?: string | null;
          document_issued_by?: string | null;
          document_expiry_date?: string | null;
          place_of_birth?: string | null;
          company_name?: string | null;
          tax_id?: string | null;
          billing_address?: string | null;
          room_preference?: string | null;
          bed_preference?: string | null;
          smoking_preference?: string | null;
          allergy_notes?: string | null;
          special_requests?: string | null;
          internal_warning?: string | null;
          email?: string | null;
          phone?: string | null;
          address_line?: string | null;
          city?: string | null;
          zip?: string | null;
          country?: string | null;
          date_of_birth?: string | null;
          nationality?: string | null;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          hotel_id?: string;
          first_name?: string | null;
          last_name?: string;
          gender?: string | null;
          language?: string | null;
          vip?: boolean;
          blacklist?: boolean;
          marketing_consent?: boolean;
          secondary_phone?: string | null;
          document_type?: string | null;
          document_number?: string | null;
          document_issued_by?: string | null;
          document_expiry_date?: string | null;
          place_of_birth?: string | null;
          company_name?: string | null;
          tax_id?: string | null;
          billing_address?: string | null;
          room_preference?: string | null;
          bed_preference?: string | null;
          smoking_preference?: string | null;
          allergy_notes?: string | null;
          special_requests?: string | null;
          internal_warning?: string | null;
          email?: string | null;
          phone?: string | null;
          address_line?: string | null;
          city?: string | null;
          zip?: string | null;
          country?: string | null;
          date_of_birth?: string | null;
          nationality?: string | null;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "guests_hotel_id_fkey";
            columns: ["hotel_id"];
            isOneToOne: false;
            referencedRelation: "hotels";
            referencedColumns: ["id"];
          }
        ];
      };

      reservations: {
        Row: {
          id: string;
          hotel_id: string;
          room_id: string | null;
          primary_guest_id: string;
          status: "inquiry" | "confirmed" | "checked_in" | "checked_out" | "cancelled" | "no_show";
          check_in: string;
          check_out: string;
          adults: number;
          children: number;
          notes: string | null;
          created_at: string;
          updated_at: string;
          reservation_type: "overnight" | "day_use";
          checked_in_at: string | null;
          checked_out_at: string | null;
          folio_locked: boolean;
          group_id: string | null;
          room_type_id: string | null;
        };
        Insert: {
          id?: string;
          hotel_id: string;
          room_id: string | null;
          primary_guest_id: string;
          status?: "inquiry" | "confirmed" | "checked_in" | "checked_out" | "cancelled" | "no_show";
          check_in: string;
          check_out: string;
          adults?: number;
          children?: number;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
          reservation_type?: "overnight" | "day_use";
          checked_in_at?: string | null;
          checked_out_at?: string | null;
          folio_locked?: boolean;
          group_id?: string | null;
          room_type_id?: string | null;
        };
        Update: {
          id?: string;
          hotel_id?: string;
          room_id?: string | null;
          primary_guest_id?: string;
          status?: "inquiry" | "confirmed" | "checked_in" | "checked_out" | "cancelled" | "no_show";
          check_in?: string;
          check_out?: string;
          adults?: number;
          children?: number;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
          room_type_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "reservations_hotel_id_fkey";
            columns: ["hotel_id"];
            isOneToOne: false;
            referencedRelation: "hotels";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservations_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: false;
            referencedRelation: "rooms";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservations_primary_guest_id_fkey";
            columns: ["primary_guest_id"];
            isOneToOne: false;
            referencedRelation: "guests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservations_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "reservation_groups";
            referencedColumns: ["id"];
          }
        ];
      };
      reservation_groups: {
        Row: { id: string; hotel_id: string; name: string; notes: string | null; created_at: string; updated_at: string; };
        Insert: { id?: string; hotel_id: string; name: string; notes?: string | null; created_at?: string; updated_at?: string; };
        Update: { id?: string; hotel_id?: string; name?: string; notes?: string | null; created_at?: string; updated_at?: string; };
        Relationships: [{ foreignKeyName: "reservation_groups_hotel_id_fkey"; columns: ["hotel_id"]; isOneToOne: false; referencedRelation: "hotels"; referencedColumns: ["id"]; }];
      };
      reservation_guests: {
        Row: {
          id: string;
          hotel_id: string;
          reservation_id: string;
          guest_id: string;
        };
        Insert: {
          id?: string;
          hotel_id: string;
          reservation_id: string;
          guest_id: string;
        };
        Update: {
          id?: string;
          hotel_id?: string;
          reservation_id?: string;
          guest_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "reservation_guests_hotel_id_fkey";
            columns: ["hotel_id"];
            isOneToOne: false;
            referencedRelation: "hotels";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_guests_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_guests_guest_id_fkey";
            columns: ["guest_id"];
            isOneToOne: false;
            referencedRelation: "guests";
            referencedColumns: ["id"];
          }
        ];
      };

      room_stays: {
        Row: { id: string; hotel_id: string; reservation_id: string; room_id: string; check_in: string; check_out: string; status: "reserved" | "in_house" | "departed" | "cancelled" | "no_show"; sort_order: number; created_at: string; updated_at: string; };
        Insert: { id?: string; hotel_id: string; reservation_id: string; room_id: string; check_in: string; check_out: string; status?: "reserved" | "in_house" | "departed" | "cancelled" | "no_show"; sort_order?: number; created_at?: string; updated_at?: string; };
        Update: { id?: string; hotel_id?: string; reservation_id?: string; room_id?: string; check_in?: string; check_out?: string; status?: "reserved" | "in_house" | "departed" | "cancelled" | "no_show"; sort_order?: number; created_at?: string; updated_at?: string; };
        Relationships: [
          { foreignKeyName: "room_stays_hotel_id_fkey"; columns: ["hotel_id"]; isOneToOne: false; referencedRelation: "hotels"; referencedColumns: ["id"] },
          { foreignKeyName: "room_stays_reservation_id_fkey"; columns: ["reservation_id"]; isOneToOne: false; referencedRelation: "reservations"; referencedColumns: ["id"] },
          { foreignKeyName: "room_stays_room_id_fkey"; columns: ["room_id"]; isOneToOne: false; referencedRelation: "rooms"; referencedColumns: ["id"] }
        ];
      };
      stay_guests: {
        Row: { id: string; hotel_id: string; reservation_id: string; room_stay_id: string; guest_id: string; role: "PRIMARY" | "ACCOMPANYING" | "CHILD" | "INFANT" | "TEEN" | "SHARER" | "PAYER"; occupant_status: "EXPECTED" | "IN_HOUSE" | "DEPARTED" | "REMOVED" | "NO_SHOW"; age_at_checkin: number | null; arrival_date: string; departure_date: string; folio_window: string; is_payer: boolean; notes: string | null; created_at: string; updated_at: string; };
        Insert: { id?: string; hotel_id: string; reservation_id: string; room_stay_id: string; guest_id: string; role?: "PRIMARY" | "ACCOMPANYING" | "CHILD" | "INFANT" | "TEEN" | "SHARER" | "PAYER"; occupant_status?: "EXPECTED" | "IN_HOUSE" | "DEPARTED" | "REMOVED" | "NO_SHOW"; age_at_checkin?: number | null; arrival_date: string; departure_date: string; folio_window?: string; is_payer?: boolean; notes?: string | null; created_at?: string; updated_at?: string; };
        Update: { id?: string; hotel_id?: string; reservation_id?: string; room_stay_id?: string; guest_id?: string; role?: "PRIMARY" | "ACCOMPANYING" | "CHILD" | "INFANT" | "TEEN" | "SHARER" | "PAYER"; occupant_status?: "EXPECTED" | "IN_HOUSE" | "DEPARTED" | "REMOVED" | "NO_SHOW"; age_at_checkin?: number | null; arrival_date?: string; departure_date?: string; folio_window?: string; is_payer?: boolean; notes?: string | null; created_at?: string; updated_at?: string; };
        Relationships: [
          { foreignKeyName: "stay_guests_hotel_id_fkey"; columns: ["hotel_id"]; isOneToOne: false; referencedRelation: "hotels"; referencedColumns: ["id"] },
          { foreignKeyName: "stay_guests_reservation_id_fkey"; columns: ["reservation_id"]; isOneToOne: false; referencedRelation: "reservations"; referencedColumns: ["id"] },
          { foreignKeyName: "stay_guests_room_stay_id_fkey"; columns: ["room_stay_id"]; isOneToOne: false; referencedRelation: "room_stays"; referencedColumns: ["id"] },
          { foreignKeyName: "stay_guests_guest_id_fkey"; columns: ["guest_id"]; isOneToOne: false; referencedRelation: "guests"; referencedColumns: ["id"] }
        ];
      };
      guest_cards: {
        Row: { id: string; hotel_id: string; reservation_id: string; room_stay_id: string; stay_guest_id: string; guest_profile_id: string; legal_first_name: string | null; legal_last_name: string | null; birth_date: string | null; nationality: string | null; document_type: string | null; document_number: string | null; address_line: string | null; city: string | null; zip: string | null; country: string | null; arrival_date: string; departure_date: string; signature: string | null; privacy_consent: boolean; marketing_consent: boolean; police_status: "NOT_READY" | "READY" | "SENT" | "ACCEPTED" | "REJECTED"; completion_status: "DRAFT" | "COMPLETED" | "VERIFIED" | "CANCELLED"; missing_required_fields: Json; completed_at: string | null; verified_at: string | null; created_at: string; updated_at: string; };
        Insert: { id?: string; hotel_id: string; reservation_id: string; room_stay_id: string; stay_guest_id: string; guest_profile_id: string; legal_first_name?: string | null; legal_last_name?: string | null; birth_date?: string | null; nationality?: string | null; document_type?: string | null; document_number?: string | null; address_line?: string | null; city?: string | null; zip?: string | null; country?: string | null; arrival_date: string; departure_date: string; signature?: string | null; privacy_consent?: boolean; marketing_consent?: boolean; police_status?: "NOT_READY" | "READY" | "SENT" | "ACCEPTED" | "REJECTED"; completion_status?: "DRAFT" | "COMPLETED" | "VERIFIED" | "CANCELLED"; missing_required_fields?: Json; completed_at?: string | null; verified_at?: string | null; created_at?: string; updated_at?: string; };
        Update: { id?: string; hotel_id?: string; reservation_id?: string; room_stay_id?: string; stay_guest_id?: string; guest_profile_id?: string; legal_first_name?: string | null; legal_last_name?: string | null; birth_date?: string | null; nationality?: string | null; document_type?: string | null; document_number?: string | null; address_line?: string | null; city?: string | null; zip?: string | null; country?: string | null; arrival_date?: string; departure_date?: string; signature?: string | null; privacy_consent?: boolean; marketing_consent?: boolean; police_status?: "NOT_READY" | "READY" | "SENT" | "ACCEPTED" | "REJECTED"; completion_status?: "DRAFT" | "COMPLETED" | "VERIFIED" | "CANCELLED"; missing_required_fields?: Json; completed_at?: string | null; verified_at?: string | null; created_at?: string; updated_at?: string; };
        Relationships: [];
      };
      folio_entries: {
        Row: { id: string; hotel_id: string; reservation_id: string; invoice_id: string | null; payment_id: string | null; source_entry_id: string | null; entry_type: "charge" | "payment" | "refund" | "discount" | "transfer" | "split"; department_id: string | null; revenue_code_id: string | null; product_id: string | null; description: string; quantity: number; unit_price_gross_cents: number; amount_cents: number; tax_rate_percent: number; posting_date: string; target_window: string; target_guest_id: string | null; stay_guest_id: string | null; notes: string | null; audit_note: string | null; created_at: string; created_by: string | null };
        Insert: { id?: string; hotel_id: string; reservation_id: string; invoice_id?: string | null; payment_id?: string | null; source_entry_id?: string | null; entry_type: "charge" | "payment" | "refund" | "discount" | "transfer" | "split"; department_id?: string | null; revenue_code_id?: string | null; product_id?: string | null; description: string; quantity?: number; unit_price_gross_cents?: number; amount_cents: number; tax_rate_percent?: number; posting_date?: string; target_window?: string; target_guest_id?: string | null; stay_guest_id?: string | null; notes?: string | null; audit_note?: string | null; created_at?: string; created_by?: string | null };
        Update: never;
        Relationships: [];
      };

      payments: {
        Row: { id: string; hotel_id: string; reservation_id: string | null; invoice_id: string | null; type: "charge" | "refund"; method: "cash" | "card" | "bank_transfer" | "online"; amount_cents: number; currency: string; paid_at: string; reference: string | null; notes: string | null; idempotency_key: string | null; fiscal_receipt_id: string | null; fiscal_signature: string | null; fiscal_status: "not_required" | "not_fiscalized" | "pending" | "signed" | "failed" | null; created_at: string };
        Insert: { id?: string; hotel_id: string; reservation_id?: string | null; invoice_id?: string | null; type: "charge" | "refund"; method: "cash" | "card" | "bank_transfer" | "online"; amount_cents: number; currency: string; paid_at?: string; reference?: string | null; notes?: string | null; idempotency_key?: string | null; fiscal_receipt_id?: string | null; fiscal_signature?: string | null; fiscal_status?: "not_required" | "not_fiscalized" | "pending" | "signed" | "failed" | null; created_at?: string };
        Update: { idempotency_key?: string | null; fiscal_receipt_id?: string | null; fiscal_signature?: string | null; fiscal_status?: "not_required" | "not_fiscalized" | "pending" | "signed" | "failed" | null };
        Relationships: [
          { foreignKeyName: "payments_hotel_id_fkey"; columns: ["hotel_id"]; isOneToOne: false; referencedRelation: "hotels"; referencedColumns: ["id"] },
          { foreignKeyName: "payments_reservation_id_fkey"; columns: ["reservation_id"]; isOneToOne: false; referencedRelation: "reservations"; referencedColumns: ["id"] },
          { foreignKeyName: "payments_invoice_id_fkey"; columns: ["invoice_id"]; isOneToOne: false; referencedRelation: "invoices"; referencedColumns: ["id"] }
        ];
      };
      invoices: {
        Row: {
          id: string;
          hotel_id: string;
          reservation_id: string | null;
          type: "invoice" | "credit_note";
          cancels_invoice_id: string | null;
          status: "draft" | "issued" | "cancelled";
          invoice_number: string | null;
          issued_at: string | null;
          bill_to_name: string | null;
          bill_to_address: string | null;
          bill_to_tax_id: string | null;
          currency: string;
          subtotal_net_cents: number;
          tax_total_cents: number;
          total_gross_cents: number;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          hotel_id: string;
          reservation_id?: string | null;
          type: "invoice" | "credit_note";
          cancels_invoice_id?: string | null;
          status?: "draft" | "issued" | "cancelled";
          invoice_number?: string | null;
          issued_at?: string | null;
          bill_to_name?: string | null;
          bill_to_address?: string | null;
          bill_to_tax_id?: string | null;
          currency: string;
          subtotal_net_cents?: number;
          tax_total_cents?: number;
          total_gross_cents?: number;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          hotel_id?: string;
          reservation_id?: string | null;
          type?: "invoice" | "credit_note";
          cancels_invoice_id?: string | null;
          status?: "draft" | "issued" | "cancelled";
          invoice_number?: string | null;
          issued_at?: string | null;
          bill_to_name?: string | null;
          bill_to_address?: string | null;
          bill_to_tax_id?: string | null;
          currency?: string;
          subtotal_net_cents?: number;
          tax_total_cents?: number;
          total_gross_cents?: number;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "invoices_hotel_id_fkey";
            columns: ["hotel_id"];
            isOneToOne: false;
            referencedRelation: "hotels";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "invoices_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "invoices_cancels_invoice_id_fkey";
            columns: ["cancels_invoice_id"];
            isOneToOne: false;
            referencedRelation: "invoices";
            referencedColumns: ["id"];
          }
        ];
      };
      invoice_items: {
        Row: {
          id: string;
          invoice_id: string;
          hotel_id: string;
          description: string;
          kind: "accommodation" | "food" | "extra" | "city_tax";
          quantity: number;
          unit_price_gross_cents: number;
          tax_rate_percent: number;
          line_gross_cents: number;
          sort_order: number;
        };
        Insert: {
          id?: string;
          invoice_id: string;
          hotel_id: string;
          description: string;
          kind: "accommodation" | "food" | "extra" | "city_tax";
          quantity: number;
          unit_price_gross_cents: number;
          tax_rate_percent: number;
          line_gross_cents: number;
          sort_order?: number;
        };
        Update: {
          id?: string;
          invoice_id?: string;
          hotel_id?: string;
          description?: string;
          kind?: "accommodation" | "food" | "extra" | "city_tax";
          quantity?: number;
          unit_price_gross_cents?: number;
          tax_rate_percent?: number;
          line_gross_cents?: number;
          sort_order?: number;
        };
        Relationships: [
          {
            foreignKeyName: "invoice_items_invoice_id_fkey";
            columns: ["invoice_id"];
            isOneToOne: false;
            referencedRelation: "invoices";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "invoice_items_hotel_id_fkey";
            columns: ["hotel_id"];
            isOneToOne: false;
            referencedRelation: "hotels";
            referencedColumns: ["id"];
          }
        ];
      };
      invoice_sequences: {
        Row: { hotel_id: string; year: number; last_number: number };
        Insert: { hotel_id: string; year: number; last_number?: number };
        Update: { hotel_id?: string; year?: number; last_number?: number };
        Relationships: [
          {
            foreignKeyName: "invoice_sequences_hotel_id_fkey";
            columns: ["hotel_id"];
            isOneToOne: false;
            referencedRelation: "hotels";
            referencedColumns: ["id"];
          }
        ];
      };
      system_error_logs: {
        Row: {
          id: string;
          user_id: string | null;
          error_type: string;
          message: string;
          stack_trace: string | null;
          component_context: string | null;
          page_url: string | null;
          route_path: string | null;
          menu_context: string | null;
          user_agent: string | null;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      log_system_error: {
        Args: {
          p_error_type: string;
          p_message: string;
          p_stack_trace?: string | null;
          p_component_context?: string | null;
          p_page_url?: string | null;
          p_route_path?: string | null;
          p_menu_context?: string | null;
          p_user_agent?: string | null;
        };
        Returns: string;
      };
      issue_invoice: {
        Args: { p_invoice_id: string };
        Returns: string;
      };
      cancel_invoice: {
        Args: { p_invoice_id: string };
        Returns: string;
      };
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
