import { useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  FileCheck2,
  FolderTree,
  KeyRound,
  LogOut,
  Package,
  Play,
  Terminal,
  type LucideIcon,
} from "lucide-react";
import { toast } from "@/lib/toast";

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface CommandBlock {
  label?: string;
  command: string;
}

interface Task {
  id: string;
  title: string;
  icon: LucideIcon;
  description: string;
  warning?: string;
  commands: CommandBlock[];
}

const TASKS: Task[] = [
  {
    id: "fsck",
    title: "Filesystem check (fsck)",
    icon: FileCheck2,
    description: "Verify and repair filesystem corruption on a disk.",
    warning:
      "Never run e2fsck on a mounted disk. Run `df -h` first and confirm the target disk is not listed.",
    commands: [
      { label: "List mounted filesystems (target disk should NOT appear)", command: "df -h" },
      { label: "Check + repair /dev/sda (replace with your target)", command: "e2fsck -f /dev/sda" },
    ],
  },
  {
    id: "mount",
    title: "Mount disks",
    icon: FolderTree,
    description: "Attach a disk so you can read/write its files.",
    commands: [
      { label: "Create a mount point", command: "mkdir -p /media/sda" },
      { label: "Mount /dev/sda read-write", command: "mount -o barrier=0 /dev/sda /media/sda" },
      { label: "List contents to verify", command: "ls /media/sda" },
    ],
  },
  {
    id: "chroot",
    title: "Change root (chroot)",
    icon: Terminal,
    description:
      "Run commands as if you were logged in to the installed system. Use this to reset the normal root password, install packages, or fix boot config.",
    commands: [
      { label: "Mount the root disk with exec permitted", command: "mount -o exec,barrier=0 /dev/sda /media/sda" },
      { label: "If already mounted without exec, remount", command: "mount -o remount,exec,barrier=0 /dev/sda /media/sda" },
      {
        label: "Bind-mount the temp filesystems (run from /media/sda)",
        command:
          "cd /media/sda\nmount -t proc proc proc/\nmount -t sysfs sys sys/\nmount -o bind /dev dev/\nmount -t devpts pts dev/pts/",
      },
      { label: "Enter the chroot", command: "chroot /media/sda /bin/bash" },
      { label: "Inside chroot — reset the normal root password", command: "passwd" },
      { label: "Leave the chroot", command: "exit" },
    ],
  },
  {
    id: "install-packages",
    title: "Install packages (apt)",
    icon: Package,
    description: "The recovery environment is Debian-based — install tools you need for recovery.",
    commands: [
      { label: "Refresh package index", command: "apt update" },
      { label: "Install a package (example: htop)", command: "apt install htop" },
    ],
  },
  {
    id: "start-ssh",
    title: "Start SSH in the recovery environment",
    icon: Play,
    description:
      "Use only if the bootstrap one-liner failed. Lets you connect from your own SSH client (and our built-in console) to the rescue environment.",
    commands: [
      { label: "Set the recovery environment's root password", command: "passwd" },
      { label: "Start the SSH server", command: "service ssh start" },
    ],
  },
  {
    id: "reset-password",
    title: "Reset normal root password",
    icon: KeyRound,
    description: "Forgot your VPS root password? Chroot into the disk and run passwd.",
    commands: [
      { label: "Mount + chroot (see the chroot task above)", command: "mount -o exec,barrier=0 /dev/sda /media/sda\ncd /media/sda\nmount -t proc proc proc/\nmount -t sysfs sys sys/\nmount -o bind /dev dev/\nmount -t devpts pts dev/pts/\nchroot /media/sda /bin/bash" },
      { label: "Reset the password", command: "passwd" },
      { label: "Exit chroot and reboot normally", command: "exit\numount /dev/sda" },
    ],
  },
  {
    id: "unmount",
    title: "Unmount before exit",
    icon: LogOut,
    description: "Always unmount disks cleanly before exiting rescue mode.",
    commands: [
      { label: "Leave any chroot first", command: "exit" },
      { label: "Unmount the disk", command: "umount /dev/sda" },
    ],
  },
];

interface RecoveryCheatsheetProps {
  className?: string;
  defaultOpenId?: string;
}

export function RecoveryCheatsheet({ className, defaultOpenId }: RecoveryCheatsheetProps) {
  const [openItems, setOpenItems] = useState<string[]>(
    defaultOpenId ? [defaultOpenId] : ["fsck"],
  );

  return (
    <div className={cn("space-y-3", className)}>
      <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
        <Terminal className="h-4 w-4" />
        Common recovery tasks — click to expand. Commands are copyable.
      </div>
      <Accordion
        type="multiple"
        value={openItems}
        onValueChange={(v) => setOpenItems(v as string[])}
        className="rounded-lg border border-border/60 bg-card/30"
      >
        {TASKS.map((task) => (
          <AccordionItem key={task.id} value={task.id} className="px-4">
            <AccordionTrigger className="text-sm hover:no-underline">
              <span className="flex items-center gap-2 text-left">
                <task.icon className="h-4 w-4 text-primary" />
                <span>{task.title}</span>
              </span>
            </AccordionTrigger>
            <AccordionContent className="space-y-3 pb-4">
              <p className="text-xs text-muted-foreground">{task.description}</p>
              {task.warning && (
                <Alert variant="destructive" className="py-3">
                  <AlertTriangle className="h-4 w-4" />
                  <AlertTitle className="text-xs">Warning</AlertTitle>
                  <AlertDescription className="text-xs">{task.warning}</AlertDescription>
                </Alert>
              )}
              <div className="space-y-2">
                {task.commands.map((block, idx) => (
                  <CommandRow key={idx} block={block} />
                ))}
              </div>
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </div>
  );
}

function CommandRow({ block }: { block: CommandBlock }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(block.command);
      setCopied(true);
      toast.short("Copied to clipboard");
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Failed to copy");
    }
  };

  return (
    <div className="space-y-1">
      {block.label && (
        <div className="text-xs text-muted-foreground">{block.label}</div>
      )}
      <div className="group relative flex items-start gap-2 rounded-md border border-border/60 bg-background/80 p-2 font-mono text-xs">
        <pre className="flex-1 overflow-x-auto whitespace-pre-wrap break-all pr-8 text-foreground">
{block.command}
        </pre>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="absolute right-1 top-1 h-7 w-7 p-0 opacity-60 transition-opacity group-hover:opacity-100"
          onClick={handleCopy}
          aria-label="Copy command"
        >
          {copied ? (
            <Check className="h-3.5 w-3.5 text-emerald-500" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
        </Button>
      </div>
    </div>
  );
}
