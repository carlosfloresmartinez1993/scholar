// Grupos · inscribir alumnos al grupo y agregarles materias.
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, ApiError, withCapacityConfirm } from "@/api/client";
import type { Group, GroupSubject, PlanSubject } from "@/api/types";
import { cn } from "@/lib/utils";
import { type GroupStudentSubjects } from "@/components/enrollment-change-dialogs";
import { StudentPicker } from "@/components/student-picker";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export interface EnrolledStudent {
  student_id: string;
  name: string;
  enrollment_number: string;
  planSubjectIds: Set<string>; // materias that student takes in this group
  subjects: GroupStudentSubjects["subjects"];
}

// Add plan subjects to a student already in the group, at any point of the term.
// Any materia of the group's plan can be picked; one the group doesn't teach yet is
// added to it. No new inscripción, so nothing is billed.
export function AddSubjectsDialog({
  group,
  student,
  planSubjects,
  onClose,
  onDone,
}: {
  group: Group;
  student: EnrolledStudent;
  planSubjects: PlanSubject[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [subjectIds, setSubjectIds] = useState<string[]>([]);
  const [override, setOverride] = useState(false);

  const add = useMutation({
    mutationFn: () =>
      api(`/students/group-enrollments/subjects`, {
        method: "POST",
        body: JSON.stringify({
          student_id: student.student_id,
          group_id: group.id,
          plan_subject_ids: subjectIds,
          override_prerequisites: override,
        }),
      }),
    onSuccess: () => {
      onDone();
      toast.success(
        subjectIds.length === 1 ? "Materia agregada" : "Materias agregadas",
      );
      onClose();
    },
    onError: (e) =>
      toast.error(
        e instanceof ApiError ? `No se pudo agregar: ${e.message}` : "Error al agregar",
        { duration: 8000 },
      ),
  });

  const byPeriod = new Map<number, PlanSubject[]>();
  for (const s of planSubjects) {
    byPeriod.set(s.period_number, [...(byPeriod.get(s.period_number) ?? []), s]);
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Agregar materias a {student.name}</DialogTitle>
          <DialogDescription>
            Materias del plan hasta el cuatrimestre del grupo ({group.period_number}.º)
            que cursará en {group.code}; una anterior que tenga reprobada queda como
            recursamiento. Si el grupo aún no la imparte, se agrega. No genera cargos.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            add.mutate();
          }}
        >
          <div className="max-h-72 space-y-3 overflow-y-auto rounded-md border p-2">
            {[...byPeriod.entries()]
              .sort(([a], [b]) => a - b)
              .map(([period, subjects]) => (
                <div key={period} className="space-y-1">
                  <p className="px-2 text-xs font-bold text-muted-foreground">
                    Periodo {period}
                  </p>
                  {subjects.map((s) => {
                    const taken = student.planSubjectIds.has(s.id);
                    // never ahead of the group's cuatrimestre
                    const later = s.period_number > group.period_number;
                    return (
                      <label
                        key={s.id}
                        className={cn(
                          "flex items-center gap-2 rounded-md px-2 py-1 text-sm",
                          taken || later ? "text-muted-foreground" : "hover:bg-muted",
                        )}
                      >
                        <Checkbox
                          disabled={taken || later}
                          checked={taken || subjectIds.includes(s.id)}
                          onCheckedChange={(v) =>
                            setSubjectIds(
                              v === true
                                ? [...subjectIds, s.id]
                                : subjectIds.filter((id) => id !== s.id),
                            )
                          }
                        />
                        <span className="font-semibold" data-numeric>
                          {s.code}
                        </span>
                        <span className="truncate">{s.name}</span>
                        {taken && (
                          <Badge variant="secondary" className="ml-auto">
                            Inscrita
                          </Badge>
                        )}
                        {later && !taken && (
                          <span className="ml-auto text-xs">Cuatrimestre posterior</span>
                        )}
                      </label>
                    );
                  })}
                </div>
              ))}
          </div>
          <details className="text-sm">
            <summary className="cursor-pointer text-muted-foreground">
              Opciones avanzadas
            </summary>
            <label className="mt-2 flex items-center gap-2 font-medium">
              <Checkbox
                checked={override}
                onCheckedChange={(v) => setOverride(v === true)}
              />
              Omitir validación de seriación (autorización especial)
            </label>
          </details>
          <DialogFooter>
            <Button
              type="submit"
              className="font-bold"
              disabled={add.isPending || subjectIds.length === 0}
            >
              {add.isPending ? "Agregando…" : "Agregar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function EnrollDialog({
  open,
  onOpenChange,
  group,
  groupSubjects,
  subjectName,
  onDone,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  group: Group;
  groupSubjects: GroupSubject[];
  subjectName: (planSubjectId: string) => string;
  onDone: () => void;
}) {
  const [studentId, setStudentId] = useState("");
  const [subjectIds, setSubjectIds] = useState<string[]>([]);
  const [override, setOverride] = useState(false);
  const [waiveEnrollmentFee, setWaiveEnrollmentFee] = useState(false);

  // only students of the group's campus (Servo Plantel key) and carrera: a student
  // always enters with a group, so everyone who may enroll here is already in it

  const enroll = useMutation({
    mutationFn: () =>
      withCapacityConfirm((allowOverCapacity) =>
        api(`/students/group-enrollments`, {
          method: "POST",
          body: JSON.stringify({
            student_id: studentId,
            group_id: group.id,
            plan_subject_ids: subjectIds,
            override_prerequisites: override,
            waive_enrollment_fee: waiveEnrollmentFee,
            allow_over_capacity: allowOverCapacity,
          }),
        }),
      ),
    onSuccess: () => {
      onDone();
      toast.success("Alumno inscrito. Verifica los cargos en su estado de cuenta");
      onOpenChange(false);
      setStudentId("");
      setSubjectIds([]);
      setOverride(false);
      setWaiveEnrollmentFee(false);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 409) {
        toast.error(`No se pudo inscribir: ${e.message}`, { duration: 8000 });
      } else {
        toast.error(e instanceof ApiError ? e.message : "Error al inscribir");
      }
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Inscribir alumno a {group.code}</DialogTitle>
          <DialogDescription>
            Solo aparecen alumnos de la carrera del grupo; los de nuevo ingreso
            se inscriben desde «Inscripciones». Se validará la seriación y que el
            RVOE del plan esté vigente. Si no selecciona materias se inscribirá a
            todas.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            enroll.mutate();
          }}
        >
          <div className="grid gap-2">
            <Label>Alumno</Label>
            <StudentPicker
              value={studentId}
              onChange={setStudentId}
              filters={{
                campus_id: group.campus_id,
                carrera_of_plan_version_id: group.plan_version_id,
              }}
            />
          </div>
          <div className="grid gap-2">
            <Label>Materias (opcional — vacío inscribe todas)</Label>
            <div className="max-h-44 space-y-1 overflow-y-auto rounded-md border p-2">
              {groupSubjects.map((gs) => (
                <label
                  key={gs.id}
                  className="flex items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-muted"
                >
                  <Checkbox
                    checked={subjectIds.includes(gs.plan_subject_id)}
                    onCheckedChange={(v) =>
                      setSubjectIds(
                        v === true
                          ? [...subjectIds, gs.plan_subject_id]
                          : subjectIds.filter(
                              (id) => id !== gs.plan_subject_id,
                            ),
                      )
                    }
                  />
                  <span className="truncate">
                    {subjectName(gs.plan_subject_id)}
                  </span>
                </label>
              ))}
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm font-medium">
            <Checkbox
              checked={waiveEnrollmentFee}
              onCheckedChange={(v) => setWaiveEnrollmentFee(v === true)}
            />
            Condonar inscripción (no cobrar)
          </label>
          <details className="text-sm">
            <summary className="cursor-pointer text-muted-foreground">
              Opciones avanzadas
            </summary>
            <label className="mt-2 flex items-center gap-2 font-medium">
              <Checkbox
                checked={override}
                onCheckedChange={(v) => setOverride(v === true)}
              />
              Omitir validación de seriación (autorización especial)
            </label>
          </details>
          <DialogFooter>
            <Button
              type="submit"
              className="font-bold"
              disabled={enroll.isPending || !studentId}
            >
              {enroll.isPending ? "Inscribiendo…" : "Inscribir"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
