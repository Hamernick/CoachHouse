"use client"

import * as React from "react"
import { Questionnaire as QuestionnairePrimitive } from "@shadcn/react/questionnaire"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

function Questionnaire({ className, ...props }: React.ComponentProps<typeof QuestionnairePrimitive.Root>) {
  return <QuestionnairePrimitive.Root data-slot="questionnaire" className={cn("flex min-w-0 flex-col gap-4", className)} {...props} />
}

function QuestionnaireProgress({ className, ...props }: React.ComponentProps<typeof QuestionnairePrimitive.Progress>) {
  return <QuestionnairePrimitive.Progress data-slot="questionnaire-progress" className={cn("text-muted-foreground text-xs", className)} {...props} />
}

function QuestionnaireItem({ className, ...props }: React.ComponentProps<typeof QuestionnairePrimitive.Item>) {
  return <QuestionnairePrimitive.Item data-slot="questionnaire-item" className={cn("min-w-0 border-0 p-0", className)} {...props} />
}

function QuestionnaireTitle({ className, ...props }: React.ComponentProps<typeof QuestionnairePrimitive.Title>) {
  return <QuestionnairePrimitive.Title data-slot="questionnaire-title" className={cn("mb-2 text-sm font-medium", className)} {...props} />
}

function QuestionnaireDescription({ className, ...props }: React.ComponentProps<typeof QuestionnairePrimitive.Description>) {
  return <QuestionnairePrimitive.Description data-slot="questionnaire-description" className={cn("text-muted-foreground mb-3 text-sm", className)} {...props} />
}

function QuestionnaireChoices({ className, ...props }: React.ComponentProps<typeof QuestionnairePrimitive.Choices>) {
  return <QuestionnairePrimitive.Choices data-slot="questionnaire-choices" className={cn("flex min-w-0 flex-col gap-2", className)} {...props} />
}

function QuestionnaireChoice({ className, children, ...props }: React.ComponentProps<typeof QuestionnairePrimitive.Choice>) {
  return <QuestionnairePrimitive.Choice
    data-slot="questionnaire-choice"
    className={cn("border-input hover:bg-accent has-focus-visible:ring-ring flex min-h-11 min-w-0 cursor-pointer items-center gap-3 rounded-md border px-3 py-2 text-sm has-focus-visible:ring-2 data-disabled:cursor-not-allowed data-disabled:opacity-50 data-checked:border-primary", className)}
    {...props}
  >
    <QuestionnairePrimitive.ChoiceInput className="accent-primary size-4 shrink-0" />
    <QuestionnairePrimitive.ChoiceLabel className="min-w-0 break-words">{children}</QuestionnairePrimitive.ChoiceLabel>
  </QuestionnairePrimitive.Choice>
}

function QuestionnaireInput({ render, ...props }: React.ComponentProps<typeof QuestionnairePrimitive.Input>) {
  return <QuestionnairePrimitive.Input data-slot="questionnaire-input" render={render ?? <Input className="min-h-11" />} {...props} />
}

function QuestionnaireError({ className, ...props }: React.ComponentProps<typeof QuestionnairePrimitive.Error>) {
  return <QuestionnairePrimitive.Error data-slot="questionnaire-error" className={cn("text-destructive mt-2 text-sm", className)} {...props} />
}

function QuestionnaireActions({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="questionnaire-actions" className={cn("flex flex-wrap items-center gap-2", className)} {...props} />
}

function QuestionnairePrevious({ children, render, ...props }: React.ComponentProps<typeof QuestionnairePrimitive.Previous>) {
  return <QuestionnairePrimitive.Previous data-slot="questionnaire-previous" render={render ?? <Button variant="outline" className="min-h-11" />} {...props}>{children ?? "Previous"}</QuestionnairePrimitive.Previous>
}

function QuestionnaireSkip({ children, render, ...props }: React.ComponentProps<typeof QuestionnairePrimitive.Skip>) {
  return <QuestionnairePrimitive.Skip data-slot="questionnaire-skip" render={render ?? <Button variant="ghost" className="min-h-11" />} {...props}>{children ?? "Skip"}</QuestionnairePrimitive.Skip>
}

function QuestionnaireNext({ children, render, ...props }: React.ComponentProps<typeof QuestionnairePrimitive.Next>) {
  return <QuestionnairePrimitive.Next data-slot="questionnaire-next" render={render ?? <Button variant="outline" className="min-h-11" />} {...props}>{children ?? "Next"}</QuestionnairePrimitive.Next>
}

function QuestionnaireSubmit({ children, render, ...props }: React.ComponentProps<typeof QuestionnairePrimitive.Submit>) {
  return <QuestionnairePrimitive.Submit data-slot="questionnaire-submit" render={render ?? <Button className="min-h-11" />} {...props}>{children ?? "Submit answers"}</QuestionnairePrimitive.Submit>
}

export {
  Questionnaire,
  QuestionnaireProgress,
  QuestionnaireItem,
  QuestionnaireTitle,
  QuestionnaireDescription,
  QuestionnaireChoices,
  QuestionnaireChoice,
  QuestionnaireInput,
  QuestionnaireError,
  QuestionnaireActions,
  QuestionnairePrevious,
  QuestionnaireSkip,
  QuestionnaireNext,
  QuestionnaireSubmit,
}
