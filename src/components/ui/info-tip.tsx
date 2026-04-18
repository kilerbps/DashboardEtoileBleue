/**
 * ============================================================================
 * InfoTip — Icône d'aide contextuelle avec tooltip explicatif
 * ============================================================================
 *
 * Petit point d'information (ⓘ) discret, intégré partout dans l'interface
 * pour fournir des explications sur les termes métier, les métriques,
 * les statuts et les fonctionnalités du système PABX Étoile Bleue.
 *
 * Utilisation :
 *   <InfoTip content="Explication du terme ou de la fonctionnalité" />
 *
 * Props optionnelles :
 *   side : position du tooltip (top, bottom, left, right)
 *   className : classes additionnelles sur l'icône
 * ============================================================================
 */

import * as React from "react";
import { Info } from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

interface InfoTipProps {
  /** Texte explicatif affiché dans le tooltip */
  content: string;
  /** Position du tooltip */
  side?: "top" | "bottom" | "left" | "right";
  /** Classes CSS additionnelles */
  className?: string;
}

export function InfoTip({ content, side = "top", className }: InfoTipProps) {
  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            tabIndex={-1}
            className={cn(
              "inline-flex items-center justify-center w-3.5 h-3.5 rounded-full",
              "text-muted-foreground/50 hover:text-muted-foreground transition-colors",
              "focus:outline-none cursor-help flex-shrink-0",
              className
            )}
            aria-label="Information"
          >
            <Info className="w-3 h-3" />
          </button>
        </TooltipTrigger>
        <TooltipContent
          side={side}
          className="max-w-[240px] text-[10px] leading-relaxed bg-popover text-popover-foreground border-border"
        >
          {content}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
