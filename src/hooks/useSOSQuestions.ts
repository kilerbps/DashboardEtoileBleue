/**
 * Hook pour récupérer les questions SOS dynamiques avec Realtime
 */

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffect } from "react";

let _channelCounter = 0;
const uniqueChannel = (base: string) => `${base}-${++_channelCounter}-${Date.now()}`;

export interface SOSQuestionOption {
  label: string;
  weight: number;
}

export interface SOSQuestion {
  id: string;
  question_key: string;
  question_text: string;
  question_type: string;
  options: SOSQuestionOption[];
  display_order: number;
  is_active: boolean;
  is_required: boolean;
  category: string;
  template: string;
  parent_question_key: string | null;
  show_if_answer: string[] | null;
  translations: Record<string, { text: string; options?: string[] }>;
  created_at: string;
  updated_at: string;
}

export interface SOSQuestionAudit {
  id: string;
  question_id: string;
  changed_by: string | null;
  old_value: Record<string, any> | null;
  new_value: Record<string, any> | null;
  action: string;
  changed_at: string;
}

export function useSOSQuestions() {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["sos_questions"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("sos_questions")
        .select("*")
        .order("display_order");
      if (error) throw error;
      return (data || []) as unknown as SOSQuestion[];
    },
  });

  useEffect(() => {
    const channel = supabase
      .channel(uniqueChannel("sos-questions-realtime"))
      .on("postgres_changes", { event: "*", schema: "public", table: "sos_questions" }, () => {
        queryClient.invalidateQueries({ queryKey: ["sos_questions"] });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [queryClient]);

  return query;
}

export function useSOSQuestionsAudit() {
  return useQuery({
    queryKey: ["sos_questions_audit"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("sos_questions_audit")
        .select("*")
        .order("changed_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data || []) as unknown as SOSQuestionAudit[];
    },
  });
}
