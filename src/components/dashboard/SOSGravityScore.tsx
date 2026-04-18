/**
 * SOSGravityScore — Badge visuel du score de gravité calculé à partir des réponses SOS
 */

import { cn } from "@/lib/utils";
import { AlertTriangle, CheckCircle2, AlertCircle } from "lucide-react";

interface SOSGravityScoreProps {
  score: number;
  size?: "sm" | "md";
  showLabel?: boolean;
}

function getLevel(score: number): { label: string; color: string; icon: typeof AlertTriangle; bg: string } {
  if (score >= 10) return { label: "Critique", color: "text-destructive", icon: AlertTriangle, bg: "bg-destructive/10 border-destructive/30" };
  if (score >= 5) return { label: "Urgent", color: "text-warning", icon: AlertCircle, bg: "bg-warning/10 border-warning/30" };
  return { label: "Modéré", color: "text-emerald-500", icon: CheckCircle2, bg: "bg-emerald-500/10 border-emerald-500/30" };
}

export function SOSGravityScore({ score, size = "md", showLabel = true }: SOSGravityScoreProps) {
  if (score === 0) return null;

  const level = getLevel(score);
  const Icon = level.icon;

  return (
    <div className={cn(
      "inline-flex items-center gap-1 rounded-full border px-2 py-0.5",
      level.bg,
      size === "sm" ? "text-[8px]" : "text-[10px]"
    )}>
      <Icon className={cn("shrink-0", level.color, size === "sm" ? "w-2.5 h-2.5" : "w-3 h-3")} />
      <span className={cn("font-bold", level.color)}>{score}</span>
      {showLabel && <span className={cn("font-medium", level.color)}>{level.label}</span>}
    </div>
  );
}

/**
 * Calcule le score de gravité à partir des réponses et des questions configurées
 */
export function calculateGravityScore(
  responses: Array<{ question_key: string; answer: string | null }>,
  questions: Array<{ question_key: string; options: Array<{ label: string; weight: number }> }>
): number {
  return responses.reduce((total, response) => {
    if (!response.answer) return total;
    const question = questions.find(q => q.question_key === response.question_key);
    if (!question) return total;
    const option = question.options.find(o => o.label === response.answer);
    return total + (option?.weight || 0);
  }, 0);
}
