import React, { useEffect, useMemo, useState } from 'react';
import { getCoreRowModel, useReactTable, type ColumnDef } from '@tanstack/react-table';
import { GitCommit, Calendar, ExternalLink, RefreshCw, User } from 'lucide-react';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { DataGrid } from '@/components/data-grid/data-grid';
import { DataGridScrollArea } from '@/components/data-grid/data-grid-scroll-area';
import { DataGridTable } from '@/components/data-grid/data-grid-table';
import { apiClient } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import type { GitHubCommit } from '@/types/faq';

interface UpdatesManagerProps {
  /** @deprecated Cookie auth; kept for call-site compatibility. */
  token?: string;
}

export const UpdatesManager: React.FC<UpdatesManagerProps> = () => {
  const { user } = useAuth();
  const [commits, setCommits] = useState<GitHubCommit[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const fetchCommits = async (forceRefresh: boolean = false) => {
    if (!user) return;

    if (forceRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    try {
      const data = await apiClient.get<{ commits: GitHubCommit[] }>(
        `/admin/github/commits?limit=10${forceRefresh ? '&refresh=true' : ''}`,
      );
      setCommits(data.commits || []);
      if (forceRefresh) {
        toast.short('Commits refreshed');
      }
    } catch (error: any) {
      toast.errorDescribed('Failed to load commits', error.message || 'Unknown error');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchCommits();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

    if (diffDays === 0) {
      const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
      if (diffHours === 0) {
        const diffMins = Math.floor(diffMs / (1000 * 60));
        return `${diffMins} min${diffMins !== 1 ? 's' : ''} ago`;
      }
      return `${diffHours} hour${diffHours !== 1 ? 's' : ''} ago`;
    }
    if (diffDays === 1) return 'Yesterday';
    if (diffDays < 7) return `${diffDays} days ago`;

    return date.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  };

  const getCommitTypeColor = (title: string): string => {
    const lowerTitle = title.toLowerCase();
    if (lowerTitle.startsWith('feat')) return 'bg-green-500/10 text-green-500 border-green-500/20';
    if (lowerTitle.startsWith('fix')) return 'bg-red-500/10 text-red-500 border-red-500/20';
    if (lowerTitle.startsWith('docs')) return 'bg-blue-500/10 text-blue-500 border-blue-500/20';
    if (lowerTitle.startsWith('style')) return 'bg-purple-500/10 text-purple-500 border-purple-500/20';
    if (lowerTitle.startsWith('refactor')) return 'bg-yellow-500/10 text-yellow-500 border-yellow-500/20';
    if (lowerTitle.startsWith('test')) return 'bg-cyan-500/10 text-cyan-500 border-cyan-500/20';
    if (lowerTitle.startsWith('chore')) return 'bg-gray-500/10 text-gray-500 border-gray-500/20';
    return 'bg-muted text-muted-foreground border-border';
  };

  const getCommitType = (title: string): string => {
    const match = title.match(/^(\w+)(?:\(.*?\))?:/);
    if (match) return match[1];
    return 'commit';
  };

  const columns = useMemo<ColumnDef<GitHubCommit>[]>(
    () => [
      {
        id: 'type',
        header: 'Type',
        cell: ({ row }) => (
          <Badge
            variant="outline"
            className={`max-w-[100px] truncate text-xs font-medium ${getCommitTypeColor(row.original.title)}`}
          >
            {getCommitType(row.original.title)}
          </Badge>
        ),
        meta: {
          headerClassName: 'w-[90px]',
          cellClassName: 'w-[90px]',
          skeleton: <div className="h-5 w-14 bg-muted/60" />,
        },
      },
      {
        id: 'commit',
        header: 'Commit',
        cell: ({ row }) => {
          const commit = row.original;
          return (
            <div className="min-w-0 space-y-0.5">
              <div className="truncate text-sm font-medium" title={commit.title}>
                {commit.title}
              </div>
              {commit.description ? (
                <div className="line-clamp-1 text-xs text-muted-foreground" title={commit.description}>
                  {commit.description}
                </div>
              ) : null}
              <div className="font-mono text-xs text-muted-foreground">{commit.shortSha}</div>
            </div>
          );
        },
        meta: {
          headerClassName: 'min-w-0',
          cellClassName: 'min-w-0 max-w-0',
          skeleton: <div className="h-10 w-full max-w-xs bg-muted/60" />,
        },
      },
      {
        id: 'author',
        header: 'Author',
        cell: ({ row }) => {
          const author = row.original.author;
          return (
            <div className="flex min-w-0 items-center gap-2">
              {author.avatarUrl ? (
                <img
                  src={author.avatarUrl}
                  alt={author.name}
                  className="h-6 w-6 shrink-0 rounded-full"
                />
              ) : (
                <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted">
                  <User className="h-3 w-3 text-muted-foreground" />
                </div>
              )}
              <span className="truncate text-sm text-muted-foreground" title={author.username}>
                {author.username}
              </span>
            </div>
          );
        },
        meta: {
          headerClassName: 'w-[140px]',
          cellClassName: 'w-[140px] max-w-[140px]',
          skeleton: <div className="h-6 w-24 bg-muted/60" />,
        },
      },
      {
        id: 'date',
        header: 'Date',
        cell: ({ row }) => (
          <div className="flex items-center gap-1 whitespace-nowrap text-sm text-muted-foreground">
            <Calendar className="h-3 w-3 shrink-0" />
            {formatDate(row.original.date)}
          </div>
        ),
        meta: {
          headerClassName: 'w-[120px]',
          cellClassName: 'w-[120px] whitespace-nowrap',
          skeleton: <div className="h-4 w-20 bg-muted/60" />,
        },
      },
      {
        id: 'actions',
        header: () => <span className="sr-only">Actions</span>,
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex justify-end">
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button size="sm" variant="outline" asChild className="gap-1">
                    <a
                      href={row.original.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="View on GitHub"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <ExternalLink className="h-4 w-4" aria-hidden />
                      <span className="hidden sm:inline">View</span>
                    </a>
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  <p>View on GitHub</p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>
        ),
        meta: {
          headerClassName: 'w-[88px]',
          cellClassName: 'w-[88px]',
          skeleton: <div className="ml-auto h-7 w-16 bg-muted/60" />,
        },
      },
    ],
    [],
  );

  const table = useReactTable({
    data: commits,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (row) => row.sha,
  });

  return (
    <Card className="border-l-2 border-l-primary/40">
      <CardHeader className="flex flex-row items-center justify-between border-b border-border pb-4">
        <div>
          <CardTitle className="flex items-center gap-2 text-lg font-semibold">
            <GitCommit className="h-5 w-5" />
            Latest Updates
          </CardTitle>
          <CardDescription>Recent changes from the repository</CardDescription>
        </div>
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                onClick={() => fetchCommits(true)}
                disabled={refreshing}
                className="gap-2"
              >
                <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
                Refresh
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              <p>Force refresh from GitHub</p>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </CardHeader>
      <CardContent className="p-0">
        <DataGrid
          table={table}
          recordCount={commits.length}
          isLoading={loading}
          loadingMode="skeleton"
          emptyMessage={
            <p className="py-10 text-center text-sm text-muted-foreground">No commits found.</p>
          }
          tableLayout={{
            dense: true,
            headerBackground: true,
            rowBorder: true,
            width: 'fixed',
          }}
          tableClassNames={{
            header: 'text-xs font-medium text-muted-foreground',
            body: 'text-sm',
          }}
        >
          <DataGridScrollArea>
            <DataGridTable />
          </DataGridScrollArea>
        </DataGrid>
      </CardContent>
    </Card>
  );
};
