import { SafeAreaView } from "react-native-safe-area-context";
import { AppScreenHeader } from "@features/app/AppScreenHeader";
import { PipeCatalogProvider } from "@features/pipes/context/PipeCatalogContext";
import { HistoryContent } from "./components/HistoryContent";

export function HistoryScreen() {
  return (
    <PipeCatalogProvider>
      <SafeAreaView edges={["top", "left", "right"]} className="flex-1 bg-background">
        <AppScreenHeader title="History" />
        <HistoryContent />
      </SafeAreaView>
    </PipeCatalogProvider>
  );
}
