// Inscripciones: servo-style stepper wizard (one submit at the end) + the
// bulk intake (servoescolar.mx export / CSV / paste) as a secondary tab.
import { createFileRoute } from "@tanstack/react-router";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EnrollmentWizard } from "@/components/inscripciones/enrollment-wizard";
import { BulkTab } from "@/components/inscripciones/bulk-intake";

export const Route = createFileRoute("/_auth/inscripciones")({
  component: InscripcionesPage,
});

function InscripcionesPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-3xl">Inscripciones</h1>
      <Tabs defaultValue="wizard">
        <TabsList>
          <TabsTrigger value="wizard">Nueva inscripción</TabsTrigger>
          <TabsTrigger value="bulk">Alta masiva</TabsTrigger>
        </TabsList>
        <TabsContent value="wizard" className="mt-4">
          <EnrollmentWizard />
        </TabsContent>
        <TabsContent value="bulk" className="mt-4">
          <BulkTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}
