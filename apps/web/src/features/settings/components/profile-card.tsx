import { useRef } from "react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useRemoveAvatar, useUploadAvatar } from "@/features/settings/hooks/use-settings";
import { useSessionStore } from "@/stores/session-store";
import { formatDate, initials } from "@/utils/format";

export function ProfileCard({
  onEdit,
  onChangeEmail,
}: {
  onEdit: () => void;
  onChangeEmail: () => void;
}) {
  const user = useSessionStore((state) => state.session?.user)!;
  const upload = useUploadAvatar();
  const remove = useRemoveAvatar();
  const input = useRef<HTMLInputElement>(null);
  return (
    <Card id="profile">
      <CardContent className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          <Avatar className="size-16">
            {user.avatarUrl && <AvatarImage src={user.avatarUrl} alt="" />}
            <AvatarFallback className="border border-primary/25 bg-primary/15 text-lg text-primary">
              {initials(user.name)}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <h2 className="truncate font-heading text-lg font-medium">{user.name}</h2>
            <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
              <span className="truncate">{user.email}</span>
              {/* Signing in needs a verified address, so a signed-in user's always is. */}
              <Badge variant="outline">Verified</Badge>
              <button
                type="button"
                className="font-medium text-primary hover:underline max-md:min-h-10"
                onClick={onChangeEmail}
              >
                Change email
              </button>
            </p>
            <p className="text-xs text-muted-foreground">
              Member since {formatDate(user.createdAt)}
            </p>
            <div className="mt-1 flex flex-wrap gap-3 text-sm">
              <button
                type="button"
                className="font-medium text-primary hover:underline disabled:opacity-50 max-md:min-h-10"
                disabled={upload.isPending}
                onClick={() => input.current?.click()}
              >
                {upload.isPending ? "Uploading…" : user.avatarUrl ? "Change photo" : "Add photo"}
              </button>
              {user.avatarUrl && (
                <button
                  type="button"
                  className="text-muted-foreground hover:underline max-md:min-h-10"
                  disabled={remove.isPending}
                  onClick={() => remove.mutate()}
                >
                  Remove
                </button>
              )}
            </div>
            <input
              ref={input}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              aria-label="Profile photo"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) upload.mutate(file);
                event.target.value = "";
              }}
            />
          </div>
        </div>
        <Button variant="outline" onClick={onEdit}>
          Edit profile
        </Button>
      </CardContent>
    </Card>
  );
}
