import { Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { activateAudio } from "@/hooks/useCallSound";
import { useState } from "react";

interface Props {
  onActivated: () => void;
}

export function AudioActivationBanner({ onActivated }: Props) {
  const [loading, setLoading] = useState(false);

  const handleClick = async () => {
    setLoading(true);
    const ok = await activateAudio();
    setLoading(false);
    if (ok) onActivated();
  };

  return (
    <div className="w-full bg-amber-500/90 text-amber-950 px-4 py-2 flex items-center justify-center gap-3 z-50">
      <Volume2 className="h-4 w-4 shrink-0" />
      <span className="text-sm font-medium">
        Activez les notifications sonores pour recevoir les appels
      </span>
      <Button
        size="sm"
        variant="secondary"
        onClick={handleClick}
        disabled={loading}
        className="ml-2 bg-amber-950 text-amber-100 hover:bg-amber-900 h-7 text-xs"
      >
        {loading ? "Activation…" : "Activer les sons"}
      </Button>
    </div>
  );
}
