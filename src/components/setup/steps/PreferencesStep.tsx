import { useState } from "react";
import { Volume2, Bell, Globe, Palette } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { Slider } from "@/components/ui/slider";

export function PreferencesStep() {
  const [sound, setSound] = useState(true);
  const [volume, setVolume] = useState([75]);

  return (
    <div className="w-full max-w-md mx-auto space-y-6 animate-fade-in">
      <div className="text-center space-y-2">
        <h2 className="text-lg font-semibold text-foreground">Préférences</h2>
        <p className="text-sm text-muted-foreground">
          Personnalisez votre environnement de travail
        </p>
      </div>

      <div className="space-y-3">
        <div className="flex items-center gap-3 px-4 py-3 rounded-lg border border-border bg-muted/20">
          <Palette className="w-4 h-4 text-muted-foreground" />
          <div className="flex-1">
            <p className="text-sm text-foreground">Thème</p>
            <p className="text-xs text-muted-foreground">Interface sombre</p>
          </div>
          <span className="text-xs px-2 py-0.5 rounded bg-muted text-muted-foreground">Dark</span>
        </div>

        <div className="flex items-center gap-3 px-4 py-3 rounded-lg border border-border bg-muted/20">
          <Globe className="w-4 h-4 text-muted-foreground" />
          <div className="flex-1">
            <p className="text-sm text-foreground">Langue</p>
            <p className="text-xs text-muted-foreground">Interface et transcriptions</p>
          </div>
          <span className="text-xs px-2 py-0.5 rounded bg-muted text-muted-foreground">Français</span>
        </div>

        <div className="flex items-center gap-3 px-4 py-3 rounded-lg border border-border bg-muted/20">
          <Bell className="w-4 h-4 text-muted-foreground" />
          <div className="flex-1">
            <p className="text-sm text-foreground">Notifications sonores</p>
            <p className="text-xs text-muted-foreground">Sonnerie appels entrants</p>
          </div>
          <Switch checked={sound} onCheckedChange={setSound} />
        </div>

        {sound && (
          <div className="flex items-center gap-3 px-4 py-3 rounded-lg border border-border bg-muted/20 animate-fade-in">
            <Volume2 className="w-4 h-4 text-muted-foreground" />
            <div className="flex-1 space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-sm text-foreground">Volume sonnerie</p>
                <span className="text-xs text-muted-foreground font-mono">{volume[0]}%</span>
              </div>
              <Slider value={volume} onValueChange={setVolume} max={100} step={5} className="w-full" />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
