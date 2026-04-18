/**
 * CopyableCoordinates — Coordonnées GPS copiables avec bouton copier
 */

import { useState } from "react";
import { Copy, Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

interface CopyableCoordinatesProps {
  lat: number;
  lng: number;
  precision?: number;
  className?: string;
  showDegree?: boolean;
}

export function CopyableCoordinates({ lat, lng, precision = 4, className, showDegree = true }: CopyableCoordinatesProps) {
  const [copied, setCopied] = useState(false);

  if (lat == null || lng == null) return null;

  const formatted = `${lat.toFixed(precision)}${showDegree ? "°" : ""}, ${lng.toFixed(precision)}${showDegree ? "°" : ""}`;
  const copyValue = `${lat.toFixed(precision)}, ${lng.toFixed(precision)}`;

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(copyValue);
      setCopied(true);
      toast.success("Coordonnées copiées", { description: copyValue, duration: 2000 });
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Impossible de copier");
    }
  };

  return (
    <span className={cn("inline-flex items-center gap-1 group", className)}>
      <span className="font-mono text-foreground">{formatted}</span>
      <button
        onClick={handleCopy}
        className="opacity-0 group-hover:opacity-100 transition-opacity p-0.5 hover:bg-accent rounded"
        title="Copier les coordonnées"
      >
        {copied ? (
          <Check className="w-2.5 h-2.5 text-success" />
        ) : (
          <Copy className="w-2.5 h-2.5 text-muted-foreground" />
        )}
      </button>
    </span>
  );
}
