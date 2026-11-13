import { Toaster as Sonner } from "sonner";

type ToasterProps = React.ComponentProps<typeof Sonner>;

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      className="toaster group"
      position="bottom-center"
      richColors={false}
      closeButton
      toastOptions={{
        classNames: {
          toast: "group toast",
          title: "",
          description: "",
          success: "",
          error: "",
          info: "",
          warning: "",
          actionButton: "",
          cancelButton: "",
          closeButton: "",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
