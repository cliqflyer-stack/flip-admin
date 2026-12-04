import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { Loader2, Mail } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { updateAccountEmail } from "@/lib/api-client";
import { changeEmailSchema, type ChangeEmailValues } from "@/lib/account-schema";
import { useAuth } from "@/lib/auth-context";

export function ChangeEmailForm() {
  const { user, updateSession } = useAuth();
  const form = useForm<ChangeEmailValues>({
    resolver: zodResolver(changeEmailSchema(user?.email)),
    defaultValues: { email: "", currentPassword: "" },
  });

  const mutation = useMutation({
    mutationFn: updateAccountEmail,
    onSuccess: (res) => {
      updateSession({ email: res.user.email }, res.token);
      form.reset();
      toast.success("Email updated. Use the new address next time you sign in.");
    },
    onError: (err: Error) => {
      form.resetField("currentPassword");
      toast.error(err.message || "Could not update email");
    },
  });

  return (
    <Form {...form}>
      <form
        onSubmit={form.handleSubmit((values) => mutation.mutate(values))}
        className="flex flex-col gap-4 border-t pt-4"
        aria-label="Change email"
        noValidate
      >
        <div>
          <p className="text-sm font-semibold text-foreground">Change email</p>
          <p className="text-xs text-muted-foreground">
            The address you use to sign in. Confirm with your current password.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            control={form.control}
            name="email"
            render={({ field }) => (
              <FormItem>
                <FormLabel>New email</FormLabel>
                <FormControl>
                  <Input
                    type="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="currentPassword"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Current password</FormLabel>
                <FormControl>
                  <Input type="password" autoComplete="current-password" {...field} />
                </FormControl>
                <FormDescription className="sr-only">
                  Required to change your email.
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>
        <div className="flex justify-end">
          <Button
            type="submit"
            size="sm"
            disabled={mutation.isPending}
            className="h-9 gap-1.5 text-xs"
          >
            {mutation.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Mail className="h-3.5 w-3.5" />
            )}
            Update email
          </Button>
        </div>
      </form>
    </Form>
  );
}
